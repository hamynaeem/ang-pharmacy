import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive } from '@angular/router';
import {
  addDoc, collection, deleteDoc, doc, getCountFromServer, getDoc, getDocs, onSnapshot,
  orderBy, query, serverTimestamp, setDoc, Timestamp, limit, where, type DocumentData,
  type Firestore, type Unsubscribe
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { AuthService } from '../../services/auth.service';
import { FirebaseService } from '../../services/firebase.service';
import { SessionService } from '../../services/session.service';
import { createReportWorkbook } from '../../utils/report-export';
import type { User } from '../../models/user.model';

interface FormField {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'email' | 'tel' | 'textarea' | 'checkbox';
  required?: boolean;
}

interface Section {
  title: string;
  description: string;
  collection: string;
  fields: FormField[];
  readOnly?: boolean;
  adminOnly?: boolean;
}

interface SaleSummary {
  total: number;
  profit: number;
  time: string;
  id: string;
  status: string;
}

interface PosProduct {
  id: string;
  name: string;
  genericName: string;
  barcode: string;
  sellingPrice: number;
}

interface PosCartLine extends PosProduct {
  quantity: number;
}

interface PurchaseLineForm {
  medicineId: string;
  batchNumber: string;
  quantity: number;
  purchasePrice: number;
  sellingPrice: number;
  manufacturingDate: string;
  expiryDate: string;
}

interface ReturnSourceItem {
  id: string;
  medicineName: string;
  quantity: number;
  unitAmount: number;
}

interface ReturnSource {
  id: string;
  label: string;
}

const reportDefinitions: Record<string, { title: string; collection: string }> = {
  'daily-sales': { title: 'Daily sales', collection: 'sales' },
  'weekly-sales': { title: 'Weekly sales', collection: 'sales' },
  'monthly-sales': { title: 'Monthly sales', collection: 'sales' },
  'yearly-sales': { title: 'Yearly sales', collection: 'sales' },
  'profit-loss': { title: 'Profit & loss', collection: 'sales' },
  purchases: { title: 'Purchases', collection: 'purchases' },
  inventory: { title: 'Inventory valuation', collection: 'medicine_batches' },
  expiry: { title: 'Expiry report', collection: 'medicine_batches' },
  'low-stock': { title: 'Low stock report', collection: 'medicine_batches' },
  customers: { title: 'Customers', collection: 'customers' },
  suppliers: { title: 'Suppliers', collection: 'suppliers' },
  payments: { title: 'Payment report', collection: 'sales' },
  'sales-returns': { title: 'Sales returns', collection: 'returns' },
  'purchase-returns': { title: 'Purchase returns', collection: 'returns' },
  expenses: { title: 'Expenses', collection: 'expenses' }
};

const sections: Record<string, Section> = {
  medicines: {
    title: 'Medicines',
    description: 'Manage your medicine catalogue and product details.',
    collection: 'medicines',
    fields: [
      { key: 'name', label: 'Medicine name', required: true },
      { key: 'active', label: 'Available to customers', type: 'checkbox' },
      { key: 'sellingPrice', label: 'Selling price (PKR)', type: 'number', required: true },
      { key: 'genericName', label: 'Generic name' },
      { key: 'brandName', label: 'Brand name' },
      { key: 'category', label: 'Category' },
      { key: 'manufacturer', label: 'Manufacturer' },
      { key: 'barcode', label: 'Barcode' },
      { key: 'rack', label: 'Rack / shelf' },
      { key: 'image', label: 'Image URL' },
      { key: 'description', label: 'Description', type: 'textarea' }
    ]
  },
  categories: {
    title: 'Categories',
    description: 'Organize your catalogue with medicine categories.',
    collection: 'categories',
    fields: [{ key: 'name', label: 'Category name', required: true }, { key: 'description', label: 'Description' }]
  },
  inventory: {
    title: 'Inventory',
    description: 'Live batch quantities and stock valuation from Firestore.',
    collection: 'medicine_batches',
    fields: [],
    readOnly: true
  },
  expiry: {
    title: 'Expiry management',
    description: 'Review expired and upcoming medicine batches before they can be dispensed.',
    collection: 'medicine_batches',
    fields: [],
    readOnly: true
  },
  purchases: {
    title: 'Purchases',
    description: 'Confirmed supplier purchases and receiving history.',
    collection: 'purchases',
    fields: [],
    readOnly: true
  },
  sales: {
    title: 'Sales history',
    description: 'Completed transactions recorded by the trusted sales workflow.',
    collection: 'sales',
    fields: [],
    readOnly: true
  },
  'sales-returns': {
    title: 'Sales returns',
    description: 'Return records and inspection decisions.',
    collection: 'returns',
    fields: [],
    readOnly: true
  },
  'purchase-returns': {
    title: 'Purchase returns',
    description: 'Supplier return records and stock adjustments.',
    collection: 'returns',
    fields: [],
    readOnly: true
  },
  customers: {
    title: 'Customers',
    description: 'Maintain customer contact details and account records.',
    collection: 'customers',
    fields: [
      { key: 'name', label: 'Customer name', required: true },
      { key: 'phone', label: 'Phone', type: 'tel' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'address', label: 'Address', type: 'textarea' }
    ]
  },
  suppliers: {
    title: 'Suppliers',
    description: 'Manage supplier contacts and purchasing relationships.',
    collection: 'suppliers',
    fields: [
      { key: 'name', label: 'Supplier name', required: true },
      { key: 'companyName', label: 'Company' },
      { key: 'phone', label: 'Phone', type: 'tel' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'address', label: 'Address', type: 'textarea' }
    ]
  },
  expenses: {
    title: 'Expenses',
    description: 'Record operating expenses for accurate profit reporting.',
    collection: 'expenses',
    fields: [
      { key: 'description', label: 'Expense description', required: true },
      { key: 'category', label: 'Category', required: true },
      { key: 'amount', label: 'Amount (PKR)', type: 'number', required: true },
      { key: 'paymentMethod', label: 'Payment method' },
      { key: 'date', label: 'Date', type: 'date', required: true }
    ]
  },
  reports: {
    title: 'Reports & analytics',
    description: 'Current-period sales and profit are calculated from completed Firestore transactions.',
    collection: 'sales',
    fields: [],
    readOnly: true
  },
  users: {
    title: 'Team members',
    description: 'Staff accounts and role assignments are managed through the secured administration workflow.',
    collection: 'users',
    fields: [],
    readOnly: true,
    adminOnly: true
  },
  settings: {
    title: 'Settings',
    description: 'Store configuration documents. Sensitive operational settings are restricted to administrators.',
    collection: 'settings',
    fields: [
      { key: 'pharmacyName', label: 'Pharmacy name', required: true },
      { key: 'address', label: 'Store address' },
      { key: 'contactNumber', label: 'Contact number', type: 'tel' },
      { key: 'currency', label: 'Currency code' },
      { key: 'taxRate', label: 'Tax rate (%)', type: 'number' },
      { key: 'lowStockThreshold', label: 'Low stock threshold', type: 'number' },
      { key: 'expiryAlertDays', label: 'Expiry alert days', type: 'number' }
    ],
    adminOnly: true
  }
};

const navigation = [
  { label: 'Overview', path: '/admin', key: 'dashboard', group: 'Workspace' },
  { label: 'New sale', path: '/admin/pos', key: 'pos', group: 'Workspace' },
  { label: 'Medicines', path: '/admin/medicines', key: 'medicines', group: 'Catalogue' },
  { label: 'Categories', path: '/admin/categories', key: 'categories', group: 'Catalogue' },
  { label: 'Inventory', path: '/admin/inventory', key: 'inventory', group: 'Stock control' },
  { label: 'Expiry management', path: '/admin/expiry', key: 'expiry', group: 'Stock control' },
  { label: 'Purchases', path: '/admin/purchases', key: 'purchases', group: 'Transactions' },
  { label: 'Sales history', path: '/admin/sales', key: 'sales', group: 'Transactions' },
  { label: 'Sales returns', path: '/admin/sales-returns', key: 'sales-returns', group: 'Transactions' },
  { label: 'Purchase returns', path: '/admin/purchase-returns', key: 'purchase-returns', group: 'Transactions' },
  { label: 'Customers', path: '/admin/customers', key: 'customers', group: 'Directory' },
  { label: 'Suppliers', path: '/admin/suppliers', key: 'suppliers', group: 'Directory' },
  { label: 'Expenses', path: '/admin/expenses', key: 'expenses', group: 'Finance' },
  { label: 'Reports', path: '/admin/reports', key: 'reports', group: 'Finance' },
  { label: 'Users', path: '/admin/users', key: 'users', group: 'Administration' },
  { label: 'Settings', path: '/admin/settings', key: 'settings', group: 'Administration' }
];

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RouterLinkActive],
  templateUrl: './admin-dashboard.component.html',
})
export class AdminDashboardComponent implements OnInit, OnDestroy {
  readonly menu = navigation;
  get visibleMenu() {
    const role = this.currentUser()?.role;
    return this.menu.filter((item) => {
      if (item.key === 'users' || item.key === 'settings') return role === 'admin';
      if (item.key === 'purchases') return role !== 'cashier';
      if (item.key === 'purchase-returns') return role === 'admin' || role === 'pharmacist' || role === 'inventoryManager';
      if (item.key === 'sales-returns') return role === 'admin' || role === 'pharmacist' || role === 'cashier';
      if (item.key === 'expenses') return role === 'admin' || role === 'pharmacist';
      if (item.key === 'pos') return role !== 'inventoryManager';
      return true;
    });
  }
  readonly currentUser = () => this.session.currentUser();
  get firebaseConfigured(): boolean { return this.firebase.configured; }
  readonly today = new Date();
  readonly hour = this.today.getHours();
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly reportExportBusy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly search = signal('');
  readonly rows = signal<Array<DocumentData & { id: string }>>([]);
  readonly metrics = signal({ medicines: 0, batches: 0, sales: 0, profit: 0, customers: 0, suppliers: 0, lowStock: 0, expired: 0, expiring30: 0 });
  readonly recentSales = signal<SaleSummary[]>([]);
  readonly chartBars = signal<Array<{ label: string; sales: number; height: number }>>([]);
  readonly profitChartBars = signal<Array<{ label: string; profit: number; height: number }>>([]);
  readonly reportTypes = reportDefinitions;
  readonly reportColumns = ['Reference', 'Name / description', 'Date', 'Quantity', 'Amount', 'Status'];
  readonly reportSummary = signal({ count: 0, amount: 0, profit: 0, expenses: 0 });
  readonly posProducts = signal<PosProduct[]>([]);
  readonly posCart = signal<PosCartLine[]>([]);
  readonly posCustomers = signal<Array<{ id: string; name: string; phone: string }>>([]);
  readonly suppliers = signal<Array<{ id: string; name: string }>>([]);
  readonly medicineOptions = signal<Array<{ id: string; name: string }>>([]);
  readonly storeName = signal('Pharmacy');
  readonly receipt = signal<{ id: string; subtotal: number; discount: number; taxAmount: number; total: number; profit: number; customer: string; method: string; paymentStatus: string; lines: PosCartLine[] } | null>(null);
  readonly page = signal(0);
  readonly pageSize = 10;

  sectionKey = 'dashboard';
  section?: Section;
  modalOpen = false;
  editingId: string | null = null;
  formValues: Record<string, string | number | boolean> = {};
  menuOpen = false;
  darkMode = false;
  posSearch = '';
  posCustomerId = '';
  posDiscount = 0;
  posTaxRate = 0;
  posPaymentMethod: 'cash' | 'card' | 'other' = 'cash';
  posPaymentStatus: 'paid' | 'unpaid' = 'paid';
  purchaseModalOpen = false;
  purchaseBusy = false;
  purchaseSupplierId = '';
  purchaseInvoiceNumber = '';
  purchasePaymentMethod: 'cash' | 'card' | 'other' = 'cash';
  purchasePaymentStatus: 'paid' | 'unpaid' = 'paid';
  purchaseLines: PurchaseLineForm[] = [];
  staffModalOpen = false;
  staffBusy = false;
  staffName = '';
  staffEmail = '';
  staffPhone = '';
  staffRole: 'admin' | 'pharmacist' | 'cashier' | 'inventoryManager' = 'cashier';
  stockAdjustmentOpen = false;
  stockAdjustmentBusy = false;
  adjustmentBatchId = '';
  adjustmentQuantity = 0;
  adjustmentReason = '';
  reportType = 'daily-sales';
  reportStartDate = this.formatInputDate(new Date());
  reportEndDate = this.formatInputDate(new Date());
  medicineImageFile?: File;
  medicineImageUrl = '';
  returnModalOpen = false;
  inspectReturnModalOpen = false;
  returnType: 'sale' | 'purchase' = 'sale';
  returnSources = signal<ReturnSource[]>([]);
  returnSourceId = '';
  returnSourceItems = signal<ReturnSourceItem[]>([]);
  returnQuantities: Record<string, number> = {};
  returnReason = '';
  returnBusy = false;
  private returnRequestId?: string;
  inspectReturnId = '';
  inspectDecision: 'restock' | 'quarantine' | 'reject' = 'quarantine';
  inspectionNote = '';
  inspectReturnBusy = false;
  private saleRequestId?: string;
  profileOpen = false;
  profileName = '';
  profilePhone = '';
  profileCurrentPassword = '';
  profileNewPassword = '';
  profileBusy = false;
  private unsubscribe?: Unsubscribe;
  private routeSubscription?: { unsubscribe(): void };

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private firebase: FirebaseService,
    private auth: AuthService,
    private session: SessionService
  ) {}

  ngOnInit(): void {
    this.routeSubscription = this.route.paramMap.subscribe((params) => {
      this.sectionKey = params.get('section') ?? 'dashboard';
      this.section = sections[this.sectionKey];
      this.error.set('');
      this.success.set('');
      this.page.set(0);
      this.stopListening();

      const user = this.currentUser();
      if (this.sectionKey !== 'dashboard' && this.sectionKey !== 'pos'
        && (!this.section || !this.sectionAllowed(this.sectionKey, user?.role))) {
        void this.router.navigateByUrl('/admin');
        return;
      }
      if (this.section?.adminOnly && user?.role !== 'admin') {
        void this.router.navigateByUrl('/admin');
        return;
      }
      if (!this.firebaseConfigured) return;
      if (this.sectionKey === 'dashboard') void this.loadDashboard();
      else if (this.sectionKey === 'pos') void this.loadPosCatalog();
      else if (this.sectionKey === 'reports') void this.loadReport();
      else if (this.section) this.listenToSection();
    });
  }

  ngOnDestroy(): void {
    this.stopListening();
    this.routeSubscription?.unsubscribe();
  }

  get filteredRows(): Array<DocumentData & { id: string }> {
    const term = this.search().trim().toLowerCase();
    const rows = this.rows();
    if (!term) return rows;
    return rows.filter((row) => Object.values(row).some((value) => String(value ?? '').toLowerCase().includes(term)));
  }

  get visibleRows(): Array<DocumentData & { id: string }> {
    const start = this.page() * this.pageSize;
    return this.filteredRows.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredRows.length / this.pageSize));
  }

  get canCreate(): boolean {
    const role = this.currentUser()?.role;
    const allowedRoles: Record<string, User['role'][]> = {
      medicines: ['admin', 'pharmacist', 'inventoryManager'],
      categories: ['admin', 'inventoryManager'],
      customers: ['admin', 'pharmacist', 'cashier'],
      suppliers: ['admin', 'inventoryManager'],
      expenses: ['admin', 'pharmacist'],
      settings: ['admin']
    };
    return Boolean(this.section && !this.section.readOnly && role && (allowedRoles[this.sectionKey] ?? []).includes(role));
  }

  get canReceivePurchase(): boolean {
    const role = this.currentUser()?.role;
    return role === 'admin' || role === 'pharmacist' || role === 'inventoryManager';
  }

  get canManageStaff(): boolean {
    return this.currentUser()?.role === 'admin';
  }

  get canAdjustStock(): boolean {
    const role = this.currentUser()?.role;
    return role === 'admin' || role === 'pharmacist' || role === 'inventoryManager';
  }

  get canCreateReturn(): boolean {
    const role = this.currentUser()?.role;
    return this.sectionKey === 'sales-returns'
      ? role === 'admin' || role === 'pharmacist' || role === 'cashier'
      : this.sectionKey === 'purchase-returns'
        ? role === 'admin' || role === 'pharmacist' || role === 'inventoryManager'
        : false;
  }

  get canInspectReturns(): boolean {
    const role = this.currentUser()?.role;
    return role === 'admin' || role === 'pharmacist' || role === 'inventoryManager';
  }

  get posMatches(): PosProduct[] {
    const term = this.posSearch.trim().toLowerCase();
    return this.posProducts().filter((product) => !term
      || product.name.toLowerCase().includes(term)
      || product.genericName.toLowerCase().includes(term)
      || product.barcode.toLowerCase() === term);
  }

  get posSubtotal(): number {
    return this.posCart().reduce((sum, item) => sum + item.sellingPrice * item.quantity, 0);
  }

  get posTax(): number {
    return Math.max(0, this.posSubtotal - Math.max(0, this.posDiscount)) * this.posTaxRate / 100;
  }

  get posTotal(): number {
    return Math.max(0, this.posSubtotal - Math.max(0, this.posDiscount)) + this.posTax;
  }

  get headings(): string[] {
    if (this.section?.fields.length) return this.section.fields.map((field) => field.label);
    if (this.sectionKey === 'users') return ['Name', 'Email', 'Role', 'Status'];
    if (this.sectionKey === 'inventory' || this.sectionKey === 'expiry') {
      return ['Medicine', 'Batch', 'Expiry date', 'Quantity', 'Purchase price'];
    }
    return ['Reference', 'Customer / supplier', 'Date', 'Amount'];
  }

  get fieldKeys(): string[] {
    return this.section?.fields.map((field) => field.key) ?? [];
  }

  async loadDashboard(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const store = this.requireFirestore();
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const month = new Date(today.getFullYear(), today.getMonth() - 5, 1);
      const salesQuery = query(collection(store, 'sales'), where('createdAt', '>=', Timestamp.fromDate(month)), orderBy('createdAt', 'desc'));
      const [medicines, batches, customers, suppliers, salesSnapshot, settings] = await Promise.all([
        getCountFromServer(collection(store, 'medicines')),
        getDocs(collection(store, 'medicine_batches')),
        getCountFromServer(collection(store, 'customers')),
        getCountFromServer(collection(store, 'suppliers')),
        getDocs(salesQuery),
        getDoc(doc(store, 'settings/pharmacy'))
      ]);
      this.storeName.set(String(settings.get('pharmacyName') || 'Pharmacy'));

      const batchesData: DocumentData[] = batches.docs.map((snapshot) => snapshot.data());
      const sales: DocumentData[] = salesSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
      const todayStart = today.getTime();
      const todaysSales = sales.filter((sale) => (this.asDate(sale['createdAt'])?.getTime() ?? 0) >= todayStart);
      const totalAmount = todaysSales.reduce((sum, sale) => sum + this.asNumber(sale['total']), 0);
      const totalProfit = todaysSales.reduce((sum, sale) => sum + this.asNumber(sale['profit']), 0);
      const thirtyDays = todayStart + 30 * 86400000;
      const thresholdValue = settings.exists() ? settings.get('lowStockThreshold') : 10;
      if (thresholdValue !== undefined && (typeof thresholdValue !== 'number' || !Number.isInteger(thresholdValue) || thresholdValue < 0)) {
        throw new Error('The saved low-stock threshold is invalid. Update Pharmacy settings.');
      }
      const threshold = thresholdValue === undefined ? 10 : thresholdValue;
      this.metrics.set({
        medicines: medicines.data().count,
        batches: batches.size,
        sales: totalAmount,
        profit: totalProfit,
        customers: customers.data().count,
        suppliers: suppliers.data().count,
        lowStock: batchesData.filter((batch) => this.asNumber(batch['quantity']) <= this.asNumber(batch['minimumStock'] ?? threshold)).length,
        expired: batchesData.filter((batch) => {
          const expiry = this.asDate(batch['expiryDate']);
          return expiry !== null && expiry < today;
        }).length,
        expiring30: batchesData.filter((batch) => {
          const expiry = this.asDate(batch['expiryDate'])?.getTime();
          return expiry !== undefined && expiry >= todayStart && expiry <= thirtyDays;
        }).length
      });

      this.recentSales.set(sales.slice(0, 5).map((sale) => ({
        id: sale['id'],
        total: this.asNumber(sale['total']),
        profit: this.asNumber(sale['profit']),
        time: this.formatDate(sale['createdAt']),
        status: String(sale['paymentStatus'] ?? 'paid')
      })));

      const monthly = new Map<string, number>();
      const monthlyProfit = new Map<string, number>();
      for (let offset = 5; offset >= 0; offset--) {
        const date = new Date(today.getFullYear(), today.getMonth() - offset, 1);
        const label = date.toLocaleString('en', { month: 'short' });
        monthly.set(label, 0);
        monthlyProfit.set(label, 0);
      }
      for (const sale of sales) {
        const date = this.asDate(sale['createdAt']);
        if (!date) continue;
        const key = date.toLocaleString('en', { month: 'short' });
        if (monthly.has(key)) monthly.set(key, (monthly.get(key) ?? 0) + this.asNumber(sale['total']));
        if (monthlyProfit.has(key)) monthlyProfit.set(key, (monthlyProfit.get(key) ?? 0) + this.asNumber(sale['profit']));
      }
      const max = Math.max(1, ...monthly.values());
      this.chartBars.set(Array.from(monthly, ([label, amount]) => ({
        label,
        sales: amount,
        height: amount ? Math.max(8, Math.round(amount / max * 100)) : 3
      })));
      const profitMax = Math.max(1, ...monthlyProfit.values());
      this.profitChartBars.set(Array.from(monthlyProfit, ([label, amount]) => ({
        label,
        profit: amount,
        height: amount ? Math.max(8, Math.round(amount / profitMax * 100)) : 3
      })));
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  changeReportType(type: string): void {
    if (!reportDefinitions[type]) return;
    this.reportType = type;
    const today = new Date();
    const start = new Date(today);
    if (type === 'daily-sales') {
      // The selected day is the default report period.
    } else if (type === 'weekly-sales') {
      start.setDate(today.getDate() - 6);
    } else if (type === 'monthly-sales' || type === 'profit-loss') {
      start.setDate(1);
    } else if (type === 'yearly-sales') {
      start.setMonth(0, 1);
    } else if (type === 'expiry') {
      start.setTime(today.getTime());
      const expiryEnd = new Date(today.getTime() + 90 * 86400000);
      this.reportStartDate = this.formatInputDate(start);
      this.reportEndDate = this.formatInputDate(expiryEnd);
      return;
    } else {
      start.setDate(1);
    }
    this.reportStartDate = this.formatInputDate(start);
    this.reportEndDate = this.formatInputDate(today);
  }

  async loadReport(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    this.success.set('');
    this.page.set(0);
    try {
      const store = this.requireFirestore();
      const definition = reportDefinitions[this.reportType];
      if (!definition) throw new Error('Choose a supported report type.');
      const start = new Date(`${this.reportStartDate}T00:00:00`);
      const end = new Date(`${this.reportEndDate}T00:00:00`);
      if (!this.reportStartDate || !this.reportEndDate || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
        throw new Error('Choose a valid date range where the start date is on or before the end date.');
      }
      const endExclusive = new Date(end);
      endExclusive.setDate(endExclusive.getDate() + 1);
      const collectionRef = collection(store, definition.collection);
      const timestampReport = ['sales', 'purchases', 'returns'].includes(definition.collection);
      const targetQuery = timestampReport
        ? query(collectionRef,
          where('createdAt', '>=', Timestamp.fromDate(start)),
          where('createdAt', '<', Timestamp.fromDate(endExclusive)),
          orderBy('createdAt', 'desc'),
          limit(5000))
        : query(collectionRef, limit(5000));
      const snapshot = await getDocs(targetQuery);
      const allRows: Array<DocumentData & { id: string }> = snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const nearExpiryEnd = new Date(todayStart.getTime() + 90 * 86400000);
      let filtered = allRows;

      if (this.reportType === 'sales-returns') filtered = filtered.filter((row) => row['type'] === 'sale' && row['status'] !== 'rejected');
      if (this.reportType === 'purchase-returns') filtered = filtered.filter((row) => row['type'] === 'purchase');
      if (this.reportType === 'expenses') {
        filtered = filtered.filter((row) => {
          const date = this.asDate(row['date']) ?? this.asDate(row['createdAt']);
          return date !== null && date >= start && date < endExclusive;
        });
      }
      if (this.reportType === 'customers' || this.reportType === 'suppliers') {
        filtered = filtered.filter((row) => {
          const date = this.asDate(row['createdAt']);
          return date !== null && date >= start && date < endExclusive;
        });
      }
      if (this.reportType === 'low-stock') {
        filtered = filtered.filter((row) => this.asNumber(row['quantity']) <= this.asNumber(row['minimumStock'] ?? 10));
      }
      if (this.reportType === 'expiry') {
        filtered = filtered.filter((row) => {
          const expiry = this.asDate(row['expiryDate']);
          return expiry !== null && (expiry < todayStart
            || (expiry >= start && expiry < endExclusive && expiry <= nearExpiryEnd));
        });
      }

      const rows = filtered.map((row) => {
        const quantity = this.asNumber(row['quantity'] ?? row['itemCount']);
        const dateValue = row['date'] ?? row['createdAt'] ?? row['expiryDate'];
        const amount = this.asNumber(row['total'] ?? row['amount'] ?? row['refundAmount']
          ?? (this.asNumber(row['quantity']) * this.asNumber(row['purchasePrice'])));
        return {
          id: String(row['id']),
          reference: String(row['invoiceNumber'] ?? row['saleId'] ?? row['purchaseId'] ?? row['name'] ?? row['id']).slice(0, 18),
          name: String(row['customerName'] ?? row['supplierName'] ?? row['medicineName'] ?? row['description'] ?? row['name'] ?? '—'),
          date: this.formatDate(dateValue),
          quantity: quantity || '—',
          amount,
          profit: this.asNumber(row['profit']),
          status: String(row['paymentStatus'] ?? row['status'] ?? row['role'] ?? 'Recorded')
        };
      });
      this.rows.set(rows);

      const totalAmount = filtered.reduce((sum, row) => {
        const rowAmount = row['total'] ?? row['amount'] ?? row['refundAmount'];
        const stockAmount = this.asNumber(row['quantity']) * this.asNumber(row['purchasePrice']);
        return sum + this.asNumber(rowAmount ?? stockAmount);
      }, 0);
      const totalProfit = filtered.reduce((sum, row) => sum + this.asNumber(row['profit']), 0);
      let acceptedReturnRefunds = 0;
      let returnedProfit = 0;
      if (this.reportType === 'profit-loss') {
        const returnSnapshot = await getDocs(query(collection(store, 'returns'),
          where('createdAt', '>=', Timestamp.fromDate(start)),
          where('createdAt', '<', Timestamp.fromDate(endExclusive)),
          orderBy('createdAt', 'desc'),
          limit(5000)));
        for (const record of returnSnapshot.docs) {
          if (record.get('type') !== 'sale' || !['approved_restock', 'approved_quarantine'].includes(String(record.get('status')))) continue;
          acceptedReturnRefunds += this.asNumber(record.get('refundAmount'));
          const items = record.get('items');
          if (Array.isArray(items)) {
            returnedProfit += items.reduce((sum, item) => typeof item === 'object' && item !== null
              ? sum + this.asNumber(item['profitAdjustment'])
              : sum, 0);
          }
        }
      }
      const totalExpenses = this.reportType === 'expenses'
        ? totalAmount
        : this.reportType === 'profit-loss'
          ? await this.sumExpenses(store, start, endExclusive)
          : 0;
      this.reportSummary.set({
        count: filtered.length,
        amount: this.reportType === 'profit-loss' ? totalAmount - acceptedReturnRefunds : totalAmount,
        profit: this.reportType === 'profit-loss' ? totalProfit - returnedProfit - totalExpenses : totalProfit,
        expenses: totalExpenses
      });
      if (snapshot.size === 5000) this.success.set('This report reached the 5,000-record query limit. Narrow the date range for a complete result.');
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  exportReportCsv(): void {
    const data = this.rows();
    if (!data.length) {
      this.error.set('There are no report rows to export.');
      return;
    }
    const headers = ['Reference', 'Name / description', 'Date', 'Quantity', 'Amount', 'Profit', 'Status'];
    const values = data.map((row) => [
      row['reference'], row['name'], row['date'], row['quantity'], row['amount'], row['profit'], row['status']
    ]);
    const csv = [headers, ...values].map((line) => line.map((value) => this.csvCell(value)).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${this.reportType}-${this.reportStartDate}-to-${this.reportEndDate}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async exportReportExcel(): Promise<void> {
    const data = this.rows();
    if (!data.length) {
      this.error.set('There are no report rows to export.');
      return;
    }
    if (this.reportExportBusy()) return;
    this.reportExportBusy.set(true);
    this.error.set('');
    try {
      const workbookBytes = await createReportWorkbook(data.map((row) => ({
        reference: String(row['reference'] ?? ''),
        name: String(row['name'] ?? ''),
        date: String(row['date'] ?? ''),
        quantity: typeof row['quantity'] === 'number' ? row['quantity'] : String(row['quantity'] ?? ''),
        amount: this.asNumber(row['amount']),
        profit: this.asNumber(row['profit']),
        status: String(row['status'] ?? '')
      })), reportDefinitions[this.reportType].title);
      const file = new Blob([workbookBytes.slice().buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${this.reportType}-${this.reportStartDate}-to-${this.reportEndDate}.xlsx`;
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      this.error.set(`Excel export failed: ${this.errorMessage(error)}`);
    } finally {
      this.reportExportBusy.set(false);
    }
  }

  printReport(): void {
    const data = this.rows();
    if (!data.length) {
      this.error.set('There are no report rows to print.');
      return;
    }
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      this.error.set('Allow pop-ups to print or save this report as PDF.');
      return;
    }
    const body = data.map((row) => `<tr><td>${this.escapeHtml(row['reference'])}</td><td>${this.escapeHtml(row['name'])}</td><td>${this.escapeHtml(row['date'])}</td><td>${this.escapeHtml(row['quantity'])}</td><td>${this.escapeHtml(`PKR ${this.asNumber(row['amount']).toLocaleString()}`)}</td><td>${this.escapeHtml(row['status'])}</td></tr>`).join('');
    printWindow.document.write(`<!doctype html><html><head><title>${this.escapeHtml(reportDefinitions[this.reportType].title)}</title><style>body{font:14px Arial,sans-serif;color:#17233a;padding:24px}h1{margin-bottom:4px}small{color:#64748b}table{border-collapse:collapse;width:100%;margin-top:24px}th,td{border-bottom:1px solid #dbe3ee;padding:10px;text-align:left}th{background:#f1f5f9}</style></head><body><h1>${this.escapeHtml(reportDefinitions[this.reportType].title)}</h1><small>${this.reportStartDate} — ${this.reportEndDate} · ${data.length} records</small><table><thead><tr><th>Reference</th><th>Name / description</th><th>Date</th><th>Quantity</th><th>Amount</th><th>Status</th></tr></thead><tbody>${body}</tbody></table><script>window.onload=()=>window.print();</script></body></html>`);
    printWindow.document.close();
  }

  private async sumExpenses(store: Firestore, start: Date, endExclusive: Date): Promise<number> {
    const snapshot = await getDocs(query(collection(store, 'expenses'), limit(5000)));
    return snapshot.docs.reduce((sum, item) => {
      const date = this.asDate(item.get('date')) ?? this.asDate(item.get('createdAt'));
      return date !== null && date >= start && date < endExclusive ? sum + this.asNumber(item.get('amount')) : sum;
    }, 0);
  }

  private csvCell(value: unknown): string {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(value)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  private escapeHtml(value: unknown): string {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character] ?? character);
  }

  openReturn(): void {
    if (!this.canCreateReturn) return;
    this.returnType = this.sectionKey === 'purchase-returns' ? 'purchase' : 'sale';
    this.returnSourceId = '';
    this.returnSourceItems.set([]);
    this.returnQuantities = {};
    this.returnReason = '';
    this.returnRequestId = undefined;
    this.returnModalOpen = true;
    void this.loadReturnSources();
  }

  async loadReturnSources(): Promise<void> {
    try {
      const store = this.requireFirestore();
      const collectionName = this.returnType === 'sale' ? 'sales' : 'purchases';
      const records = await getDocs(query(collection(store, collectionName), orderBy('createdAt', 'desc'), limit(100)));
      this.returnSources.set(records.docs.map((record) => ({
        id: record.id,
        label: `${record.get('invoiceNumber') ?? record.id.slice(0, 10)} · PKR ${this.asNumber(record.get('total')).toLocaleString()} · ${this.formatDate(record.get('createdAt'))}`
      })));
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  async selectReturnSource(sourceId: string): Promise<void> {
    this.returnSourceId = sourceId;
    this.returnSourceItems.set([]);
    this.returnQuantities = {};
    if (!sourceId) return;
    try {
      const store = this.requireFirestore();
      const sourceField = this.returnType === 'sale' ? 'saleId' : 'purchaseId';
      const itemCollection = this.returnType === 'sale' ? 'sale_items' : 'purchase_items';
      const snapshot = await getDocs(query(collection(store, itemCollection), where(sourceField, '==', sourceId)));
      this.returnSourceItems.set(snapshot.docs.map((item) => ({
        id: item.id,
        medicineName: String(item.get('medicineName') ?? 'Medicine'),
        quantity: this.asNumber(item.get('quantity')),
        unitAmount: this.asNumber(item.get(this.returnType === 'sale' ? 'unitPrice' : 'purchasePrice'))
      })));
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  async submitReturn(): Promise<void> {
    if (!this.canCreateReturn || this.returnBusy) return;
    const items = Object.entries(this.returnQuantities)
      .filter(([, quantity]) => Number(quantity) > 0)
      .map(([itemId, quantity]) => ({ itemId, quantity: Number(quantity) }));
    if (!this.returnSourceId || !items.length || !this.returnReason.trim()) {
      this.error.set('Select an original invoice, enter a quantity for at least one item, and provide a return reason.');
      return;
    }
    if (items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1
      || item.quantity > (this.returnSourceItems().find((sourceItem) => sourceItem.id === item.itemId)?.quantity ?? 0))) {
      this.error.set('Return quantities must be whole numbers and cannot exceed the original item quantities.');
      return;
    }
    this.returnBusy = true;
    this.error.set('');
    try {
      const functions = this.firebase.functions();
      if (!functions) throw new Error('Firebase Cloud Functions is unavailable.');
      const callableName = this.returnType === 'sale' ? 'createSalesReturn' : 'createPurchaseReturn';
      const createReturn = httpsCallable<
        { requestId: string; saleId?: string; purchaseId?: string; items: Array<{ itemId: string; quantity: number }>; reason: string },
        { returnId: string; refundAmount: number; status: string }
      >(functions, callableName);
      this.returnRequestId ??= crypto.randomUUID();
      const result = await createReturn({
        requestId: this.returnRequestId,
        ...(this.returnType === 'sale' ? { saleId: this.returnSourceId } : { purchaseId: this.returnSourceId }),
        items,
        reason: this.returnReason.trim()
      });
      this.returnModalOpen = false;
      this.returnRequestId = undefined;
      this.success.set(this.returnType === 'sale'
        ? `Sales return recorded for inspection · provisional refund PKR ${result.data.refundAmount.toLocaleString()}. No stock was restored.`
        : `Purchase return submitted · PKR ${result.data.refundAmount.toLocaleString()} supplier credit pending.`);
      this.stopListening();
      this.listenToSection();
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.returnBusy = false;
    }
  }

  openInspectReturn(row: DocumentData & { id: string }): void {
    if (!this.canInspectReturns || row['status'] !== 'pending_inspection') return;
    this.inspectReturnId = row.id;
    this.inspectDecision = 'quarantine';
    this.inspectionNote = '';
    this.inspectReturnModalOpen = true;
  }

  async inspectReturn(): Promise<void> {
    if (!this.canInspectReturns || this.inspectReturnBusy || !this.inspectionNote.trim()) {
      if (!this.inspectionNote.trim()) this.error.set('Add an inspection note before deciding this return.');
      return;
    }
    this.inspectReturnBusy = true;
    this.error.set('');
    try {
      const functions = this.firebase.functions();
      if (!functions) throw new Error('Firebase Cloud Functions is unavailable.');
      const inspect = httpsCallable<
        { returnId: string; decision: string; inspectionNote: string },
        { status: string; refundAmount: number }
      >(functions, 'inspectSalesReturn');
      const result = await inspect({
        returnId: this.inspectReturnId,
        decision: this.inspectDecision,
        inspectionNote: this.inspectionNote.trim()
      });
      this.inspectReturnModalOpen = false;
      this.success.set(`Inspection complete · ${result.data.status.replace('_', ' ')} · refund PKR ${result.data.refundAmount.toLocaleString()}.`);
      this.stopListening();
      this.listenToSection();
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.inspectReturnBusy = false;
    }
  }

  async loadPosCatalog(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const store = this.requireFirestore();
      const [medicines, customers, settings] = await Promise.all([
        getDocs(query(collection(store, 'medicines'), orderBy('name'), limit(200))),
        getDocs(query(collection(store, 'customers'), orderBy('name'), limit(200))),
        getDoc(doc(store, 'settings/pharmacy'))
      ]);
      this.posProducts.set(medicines.docs
        .filter((snapshot) => snapshot.get('active') !== false)
        .map((snapshot) => ({
          id: snapshot.id,
          name: String(snapshot.get('name') ?? ''),
          genericName: String(snapshot.get('genericName') ?? ''),
          barcode: String(snapshot.get('barcode') ?? ''),
          sellingPrice: this.asNumber(snapshot.get('sellingPrice'))
        })));
      this.posCustomers.set(customers.docs.map((snapshot) => ({
        id: snapshot.id,
        name: String(snapshot.get('name') ?? 'Customer'),
        phone: String(snapshot.get('phone') ?? '')
      })));
      this.posTaxRate = this.asNumber(settings.get('taxRate'));
      this.storeName.set(String(settings.get('pharmacyName') || 'Pharmacy'));
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  addToCart(product: PosProduct): void {
    this.posCart.update((cart) => {
      const existing = cart.find((line) => line.id === product.id);
      if (existing) return cart.map((line) => line.id === product.id ? { ...line, quantity: line.quantity + 1 } : line);
      return [...cart, { ...product, quantity: 1 }];
    });
  }

  adjustCart(productId: string, delta: number): void {
    this.posCart.update((cart) => cart
      .map((line) => line.id === productId ? { ...line, quantity: line.quantity + delta } : line)
      .filter((line) => line.quantity > 0));
  }

  async completeSale(): Promise<void> {
    if (!this.posCart().length || this.busy()) return;
    if (this.posDiscount < 0 || this.posDiscount > this.posSubtotal) {
      this.error.set('Discount must be between zero and the sale subtotal.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      const functions = this.firebase.functions();
      if (!functions) throw new Error('Firebase Cloud Functions is unavailable.');
      const createSale = httpsCallable<
        { requestId: string; items: Array<{ medicineId: string; quantity: number }>; customerId: string | null; discount: number; paymentMethod: string; paymentStatus: string },
        { saleId: string; subtotal: number; discount: number; taxAmount: number; total: number; profit: number; items: Array<{ medicineId: string; medicineName: string; quantity: number; unitPrice: number }> }
      >(functions, 'createSale');
      const customer = this.posCustomers().find((item) => item.id === this.posCustomerId);
      const lines = this.posCart();
      this.saleRequestId ??= crypto.randomUUID();
      const result = await createSale({
        requestId: this.saleRequestId,
        items: lines.map((item) => ({ medicineId: item.id, quantity: item.quantity })),
        customerId: this.posCustomerId || null,
        discount: this.posDiscount,
        paymentMethod: this.posPaymentMethod,
        paymentStatus: this.posPaymentStatus
      });
      this.receipt.set({
        id: result.data.saleId,
        subtotal: result.data.subtotal,
        discount: result.data.discount,
        taxAmount: result.data.taxAmount,
        total: result.data.total,
        profit: result.data.profit,
        customer: customer?.name ?? 'Walk-in customer',
        method: this.posPaymentMethod,
        paymentStatus: this.posPaymentStatus,
        lines: result.data.items.map((item) => ({
          id: item.medicineId,
          name: item.medicineName,
          genericName: '',
          barcode: '',
          sellingPrice: item.unitPrice,
          quantity: item.quantity
        }))
      });
      this.posCart.set([]);
      this.saleRequestId = undefined;
      this.posDiscount = 0;
      this.posCustomerId = '';
      void this.loadDashboard();
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  printReceipt(): void {
    window.print();
  }

  openPurchase(): void {
    this.purchaseSupplierId = '';
    this.purchaseInvoiceNumber = '';
    this.purchasePaymentMethod = 'cash';
    this.purchasePaymentStatus = 'paid';
    this.purchaseLines = [this.newPurchaseLine()];
    this.purchaseModalOpen = true;
    void this.loadPurchaseOptions();
  }

  addPurchaseLine(): void {
    this.purchaseLines = [...this.purchaseLines, this.newPurchaseLine()];
  }

  removePurchaseLine(index: number): void {
    if (this.purchaseLines.length > 1) this.purchaseLines = this.purchaseLines.filter((_, lineIndex) => lineIndex !== index);
  }

  async receivePurchase(): Promise<void> {
    if (this.purchaseBusy) return;
    this.purchaseBusy = true;
    this.error.set('');
    try {
      const functions = this.firebase.functions();
      if (!functions) throw new Error('Firebase Cloud Functions is unavailable.');
      const receive = httpsCallable<
        { supplierId: string; invoiceNumber: string; paymentMethod: string; paymentStatus: string; items: Array<Omit<PurchaseLineForm, 'manufacturingDate' | 'expiryDate'> & { manufacturingDate: string; expiryDate: string }> },
        { purchaseId: string; total: number }
      >(functions, 'receivePurchase');
      const result = await receive({
        supplierId: this.purchaseSupplierId,
        invoiceNumber: this.purchaseInvoiceNumber.trim(),
        paymentMethod: this.purchasePaymentMethod,
        paymentStatus: this.purchasePaymentStatus,
        items: this.purchaseLines.map((line) => ({ ...line }))
      });
      this.purchaseModalOpen = false;
      this.success.set(`Purchase received successfully · PKR ${result.data.total.toLocaleString()}`);
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.purchaseBusy = false;
    }
  }

  openStaffModal(): void {
    this.staffName = '';
    this.staffEmail = '';
    this.staffPhone = '';
    this.staffRole = 'cashier';
    this.staffModalOpen = true;
  }

  async createStaffAccount(): Promise<void> {
    if (this.staffBusy) return;
    this.staffBusy = true;
    this.error.set('');
    this.success.set('');
    try {
      const functions = this.firebase.functions();
      if (!functions) throw new Error('Firebase Cloud Functions is unavailable.');
      const create = httpsCallable<{ name: string; email: string; phone: string; role: string }, { uid: string; email: string }>(functions, 'createStaffAccount');
      const account = await create({
        name: this.staffName.trim(),
        email: this.staffEmail.trim(),
        phone: this.staffPhone.trim(),
        role: this.staffRole
      });
      this.staffModalOpen = false;
      try {
        await this.auth.sendPasswordReset(account.data.email);
        this.success.set(`Staff account created. Password setup instructions were sent to ${account.data.email}.`);
      } catch (error) {
        this.error.set(`Staff account ${account.data.email} was created, but the password setup email could not be sent: ${this.errorMessage(error)}`);
      }
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.staffBusy = false;
    }
  }

  async updateStaffAccount(row: DocumentData, role: string, active: boolean): Promise<void> {
    if (!this.canManageStaff || row['role'] === 'customer') return;
    try {
      const functions = this.firebase.functions();
      if (!functions) throw new Error('Firebase Cloud Functions is unavailable.');
      const update = httpsCallable<{ uid: string; role: string; active: boolean }, { uid: string }>(functions, 'setStaffAccount');
      await update({ uid: String(row['id']), role, active });
      this.success.set('Staff access updated.');
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  async resendStaffInvite(email: string): Promise<void> {
    try {
      await this.auth.sendPasswordReset(email);
      this.success.set(`Password setup email sent to ${email}.`);
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  openStockAdjustment(row: DocumentData & { id: string }): void {
    this.adjustmentBatchId = row.id;
    this.adjustmentQuantity = 0;
    this.adjustmentReason = '';
    this.stockAdjustmentOpen = true;
  }

  async adjustStock(): Promise<void> {
    if (this.stockAdjustmentBusy) return;
    this.stockAdjustmentBusy = true;
    this.error.set('');
    try {
      const functions = this.firebase.functions();
      if (!functions) throw new Error('Firebase Cloud Functions is unavailable.');
      const adjust = httpsCallable<{ batchId: string; quantityChange: number; reason: string }, { batchId: string; quantity: number }>(functions, 'adjustStock');
      const result = await adjust({
        batchId: this.adjustmentBatchId,
        quantityChange: Number(this.adjustmentQuantity),
        reason: this.adjustmentReason.trim()
      });
      this.success.set(`Stock adjusted. New batch quantity: ${result.data.quantity}.`);
      this.stockAdjustmentOpen = false;
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.stockAdjustmentBusy = false;
    }
  }

  listenToSection(): void {
    const definition = this.section;
    if (!definition) return;
    this.loading.set(true);
    const store = this.firebase.firestore();
    if (!store) {
      this.loading.set(false);
      this.error.set('Cloud Firestore is unavailable.');
      return;
    }
    const orderField = definition.collection === 'medicine_batches' ? 'expiryDate' : 'createdAt';
    const targetQuery = query(collection(store, definition.collection), orderBy(orderField, 'desc'));
    this.unsubscribe = onSnapshot(targetQuery, (snapshot) => {
      let docs: Array<DocumentData & { id: string }> = snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));
      if (this.sectionKey === 'expiry') {
        docs = docs.filter((row) => {
          const expiry = this.asDate(row['expiryDate']);
          return expiry !== null && expiry.getTime() <= Date.now() + 90 * 86400000;
        });
      }
      if (this.sectionKey === 'purchase-returns') docs = docs.filter((row) => row['type'] === 'purchase');
      if (this.sectionKey === 'sales-returns') docs = docs.filter((row) => row['type'] !== 'purchase');
      this.rows.set(docs);
      this.loading.set(false);
    }, (error) => {
      this.loading.set(false);
      this.error.set(this.errorMessage(error));
    });
  }

  openCreate(): void {
    if (!this.canCreate || !this.section) return;
    this.editingId = null;
    this.formValues = {};
    this.medicineImageFile = undefined;
    this.medicineImageUrl = '';
    for (const field of this.section.fields) {
      if (field.type === 'checkbox') {
        this.formValues[field.key] = true;
      } else if (field.type === 'number') {
        this.formValues[field.key] = field.key === 'expiryAlertDays' ? 30
          : field.key === 'lowStockThreshold' ? 10
            : 0;
      } else {
        this.formValues[field.key] = field.key === 'currency' ? 'PKR' : '';
      }
    }
    this.modalOpen = true;
  }

  openEdit(row: DocumentData & { id: string }): void {
    if (!this.canCreate || !this.section) return;
    this.editingId = row['id'];
    this.medicineImageFile = undefined;
    this.medicineImageUrl = String(row['image'] ?? '');
    this.formValues = {};
    for (const field of this.section.fields) {
      const value = row[field.key];
      this.formValues[field.key] = field.type === 'checkbox'
        ? value === undefined ? field.key === 'active' : Boolean(value)
        : field.type === 'number'
        ? this.asNumber(value)
        : field.type === 'date' ? this.formatInputDate(value) : String(value ?? '');
    }
    this.modalOpen = true;
  }

  selectMedicineImage(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size === 0 || file.size > 5 * 1024 * 1024) {
      input.value = '';
      this.error.set('Choose a non-empty JPEG, PNG, or WebP image smaller than 5 MB.');
      return;
    }
    this.medicineImageFile = file;
    this.error.set('');
  }

  async saveRecord(): Promise<void> {
    if (!this.section || !this.canCreate || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const store = this.requireFirestore();
      const record: DocumentData = {};
      for (const field of this.section.fields) {
        const value = this.formValues[field.key];
        if (field.type === 'checkbox') {
          record[field.key] = Boolean(value);
        } else if (field.type === 'number') {
          const number = Number(value);
          if (!Number.isFinite(number) || number < 0) throw new Error(`${field.label} must be a non-negative number.`);
          if (field.key === 'sellingPrice' && number === 0) throw new Error('Selling price must be greater than zero.');
          if (field.key === 'taxRate' && number > 100) throw new Error('Tax rate cannot exceed 100 percent.');
          if (field.key === 'lowStockThreshold' && !Number.isInteger(number)) throw new Error('Low stock threshold must be a whole number.');
          if (field.key === 'expiryAlertDays' && (!Number.isInteger(number) || number === 0)) throw new Error('Expiry alert period must be a positive whole number.');
          record[field.key] = number;
        } else {
          const text = String(value ?? '').trim();
          if (field.required && !text) throw new Error(`${field.label} is required.`);
          if (field.key === 'image' && text && new URL(text).protocol !== 'https:') {
            throw new Error('Medicine image URLs must use HTTPS.');
          }
          if (field.type === 'date' && text) record[field.key] = Timestamp.fromDate(new Date(`${text}T00:00:00`));
          else if (text) record[field.key] = text;
        }
      }
      record['updatedAt'] = serverTimestamp();
      if (this.section.collection === 'medicines') {
        const medicineId = this.editingId ?? doc(collection(store, 'medicines')).id;
        const medicineRef = doc(store, 'medicines', medicineId);
        const previous = this.editingId ? await getDoc(medicineRef) : null;
        const previousImagePath = previous?.get('imageStoragePath');
        const storage = this.medicineImageFile ? this.firebase.storage() : null;
        let uploadedPath: string | undefined;
        if (this.medicineImageFile) {
          if (!storage) throw new Error('Firebase Storage is unavailable.');
          uploadedPath = `medicine-images/${medicineId}/${crypto.randomUUID()}`;
          try {
            const imageRef = ref(storage, uploadedPath);
            await uploadBytes(imageRef, this.medicineImageFile, { contentType: this.medicineImageFile.type });
            record['image'] = await getDownloadURL(imageRef);
            record['imageStoragePath'] = uploadedPath;
          } catch (error) {
            await this.cleanupFailedImageUpload(storage, uploadedPath, error);
          }
        } else if (this.medicineImageUrl.trim()) {
          record['image'] = this.medicineImageUrl.trim();
        }
        if (!this.editingId) record['createdAt'] = serverTimestamp();
        try {
          await setDoc(medicineRef, record, { merge: true });
        } catch (error) {
          if (uploadedPath && storage) await this.cleanupFailedImageUpload(storage, uploadedPath, error);
          throw error;
        }
        if (uploadedPath && storage && typeof previousImagePath === 'string' && previousImagePath !== uploadedPath) {
          try {
            await deleteObject(ref(storage, previousImagePath));
          } catch (error) {
            this.error.set(`Medicine saved, but the previous image could not be removed: ${this.errorMessage(error)}`);
          }
        }
      } else if (this.editingId) {
        await setDoc(doc(store, this.section.collection, this.editingId), record, { merge: true });
      } else if (this.section.collection === 'settings') {
        record['createdAt'] = serverTimestamp();
        await setDoc(doc(store, 'settings', 'pharmacy'), record, { merge: true });
      } else {
        record['createdAt'] = serverTimestamp();
        await addDoc(collection(store, this.section.collection), record);
      }
      this.modalOpen = false;
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  async deleteRecord(row: DocumentData & { id: string }): Promise<void> {
    if (!this.section || !this.canCreate) return;
    if (!window.confirm(`Delete "${this.rowTitle(row)}"? This action cannot be undone.`)) return;
    try {
      const imagePath = this.section.collection === 'medicines' ? row['imageStoragePath'] : undefined;
      await deleteDoc(doc(this.requireFirestore(), this.section.collection, row['id']));
      if (typeof imagePath === 'string') {
        const storage = this.firebase.storage();
        if (!storage) throw new Error('Medicine record deleted, but Firebase Storage is unavailable to remove its image.');
        try {
          await deleteObject(ref(storage, imagePath));
        } catch (error) {
          throw new Error(`Medicine record deleted, but its stored image could not be removed: ${this.errorMessage(error)}`);
        }
      }
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  async signOut(): Promise<void> {
    try {
      await this.auth.logout();
      await this.router.navigateByUrl('/login');
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  openProfile(): void {
    const user = this.currentUser();
    this.profileName = user?.name ?? '';
    this.profilePhone = user?.phone ?? '';
    this.profileCurrentPassword = '';
    this.profileNewPassword = '';
    this.profileOpen = true;
  }

  async saveProfile(): Promise<void> {
    const user = this.currentUser();
    if (!user || this.profileBusy) return;
    if (!this.profileName.trim()) {
      this.error.set('Full name is required.');
      return;
    }
    if (this.profileNewPassword && this.profileNewPassword.length < 6) {
      this.error.set('New password must contain at least 6 characters.');
      return;
    }
    if (this.profileNewPassword && !this.profileCurrentPassword) {
      this.error.set('Enter your current password to set a new password.');
      return;
    }
    this.profileBusy = true;
    this.error.set('');
    try {
      if (this.profileNewPassword) {
        await this.auth.changePassword(this.profileCurrentPassword, this.profileNewPassword);
      }
      await this.auth.updateProfile({ name: this.profileName.trim(), phone: this.profilePhone.trim() });
      this.profileOpen = false;
      this.success.set('Your profile has been updated.');
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.profileBusy = false;
    }
  }

  toggleTheme(): void {
    this.darkMode = !this.darkMode;
  }

  changeSearch(value: string): void {
    this.search.set(value);
    this.page.set(0);
  }

  rowValue(row: DocumentData, key: string): string {
    const value = row[key];
    if (this.sectionKey === 'users' && key === 'role') {
      return String(value ?? '').replace('inventoryManager', 'Inventory manager').replace(/^\w/, (letter) => letter.toUpperCase());
    }
    if (key.toLowerCase().includes('date') || key === 'createdAt' || key === 'updatedAt') return this.formatDate(value);
    if (typeof value === 'number') return key.toLowerCase().includes('price') || key.toLowerCase().includes('amount') || key === 'total'
      ? `PKR ${value.toLocaleString()}`
      : value.toLocaleString();
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'object' && value !== null) return String((value as Record<string, unknown>)['name'] ?? '');
    return String(value ?? '—');
  }

  rowTitle(row: DocumentData): string {
    return String(row['name'] ?? row['medicineName'] ?? row['invoiceNumber'] ?? row['id'] ?? 'record');
  }

  recordStatus(row: DocumentData): string {
    if (this.sectionKey === 'users') return row['active'] === false ? 'Disabled' : 'Active';
    if (this.sectionKey === 'inventory' || this.sectionKey === 'expiry') {
      const expiry = this.asDate(row['expiryDate']);
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      if (expiry && expiry.getTime() < startOfToday.getTime()) return 'Expired';
      const daysUntilExpiry = expiry ? Math.ceil((expiry.getTime() - startOfToday.getTime()) / 86400000) : Infinity;
      if (daysUntilExpiry <= 30) return 'Expiring ≤30d';
      if (daysUntilExpiry <= 60) return 'Expiring ≤60d';
      if (daysUntilExpiry <= 90) return 'Expiring ≤90d';
      if (this.asNumber(row['quantity']) <= 10) return 'Low stock';
      return 'In stock';
    }
    return String(row['status'] ?? row['paymentStatus'] ?? 'Recorded');
  }

  recordStatusClass(row: DocumentData): string {
    const status = this.recordStatus(row).toLowerCase();
    if (status.includes('expired') || status.includes('overdue')) return 'status-danger';
    if (status.includes('disabled')) return 'status-danger';
    if (status.includes('soon') || status.includes('low') || status.includes('pending')) return 'status-warning';
    return 'status-good';
  }

  isStaff(user: User | null): boolean {
    return Boolean(user && user.role !== 'customer');
  }

  displayName(user: User | null): string {
    return user?.name || user?.email?.split('@')[0] || 'Team member';
  }

  formatDate(value: unknown): string {
    const date = this.asDate(value);
    return date ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
  }

  private formatInputDate(value: unknown): string {
    const date = this.asDate(value);
    if (!date) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private asDate(value: unknown): Date | null {
    if (value instanceof Timestamp) return value.toDate();
    if (value instanceof Date) return value;
    if (typeof value === 'string' || typeof value === 'number') {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof value === 'object' && value !== null && 'toDate' in value) {
      const date = (value as { toDate: () => Date }).toDate();
      return Number.isNaN(date.getTime()) ? null : date;
    }
    return null;
  }

  private asNumber(value: unknown): number {
    const number = Number(value ?? 0);
    return Number.isFinite(number) ? number : 0;
  }

  private async cleanupFailedImageUpload(storage: NonNullable<ReturnType<FirebaseService['storage']>>, path: string, originalError: unknown): Promise<never> {
    try {
      await deleteObject(ref(storage, path));
    } catch (cleanupError) {
      throw new Error(`The image operation failed: ${this.errorMessage(originalError)} The incomplete upload could not be removed: ${this.errorMessage(cleanupError)}`);
    }
    throw originalError;
  }

  private requireFirestore() {
    this.firebase.requireConfigured();
    const store = this.firebase.firestore();
    if (!store) throw new Error('Cloud Firestore is unavailable.');
    return store;
  }

  private async loadPurchaseOptions(): Promise<void> {
    try {
      const store = this.requireFirestore();
      const [suppliers, medicines] = await Promise.all([
        getDocs(query(collection(store, 'suppliers'), orderBy('name'), limit(200))),
        getDocs(query(collection(store, 'medicines'), orderBy('name'), limit(200)))
      ]);
      this.suppliers.set(suppliers.docs.map((snapshot) => ({ id: snapshot.id, name: String(snapshot.get('name') ?? '') })));
      this.medicineOptions.set(medicines.docs.map((snapshot) => ({ id: snapshot.id, name: String(snapshot.get('name') ?? '') })));
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  private newPurchaseLine(): PurchaseLineForm {
    return {
      medicineId: '',
      batchNumber: '',
      quantity: 1,
      purchasePrice: 0,
      sellingPrice: 0,
      manufacturingDate: '',
      expiryDate: ''
    };
  }

  private sectionAllowed(sectionKey: string, role: User['role'] | undefined): boolean {
    if (!role || role === 'customer') return false;
    if (sectionKey === 'users' || sectionKey === 'settings') return role === 'admin';
    if (sectionKey === 'purchases') return role !== 'cashier';
    if (sectionKey === 'purchase-returns') return role === 'admin' || role === 'pharmacist' || role === 'inventoryManager';
    if (sectionKey === 'sales-returns') return role === 'admin' || role === 'pharmacist' || role === 'cashier';
    if (sectionKey === 'expenses') return role === 'admin' || role === 'pharmacist';
    if (sectionKey === 'pos') return role !== 'inventoryManager';
    return true;
  }

  private errorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    return 'The request could not be completed. Check your connection and permissions.';
  }

  private stopListening(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.rows.set([]);
  }
}
