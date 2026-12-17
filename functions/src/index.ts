import { createHash, randomBytes } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  FieldValue, Timestamp, getFirestore, type DocumentData, type DocumentSnapshot, type QueryDocumentSnapshot
} from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

initializeApp();
const db = getFirestore();

type PaymentMethod = 'cash' | 'card' | 'other';
type PaymentStatus = 'paid' | 'unpaid';

interface SaleLine {
  medicineId: string;
  quantity: number;
}

interface PurchaseLine {
  medicineId: string;
  batchNumber: string;
  quantity: number;
  purchasePrice: number;
  sellingPrice: number;
  manufacturingDate: Timestamp;
  expiryDate: Timestamp;
}

interface ReturnLine {
  itemId: string;
  quantity: number;
}

function requireString(value: unknown, name: string, maxLength = 150): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > maxLength) {
    throw new HttpsError('invalid-argument', `${name} is required and must be at most ${maxLength} characters.`);
  }
  return value.trim();
}

function requireDocumentId(value: unknown, name: string): string {
  const id = requireString(value, name, 128);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new HttpsError('invalid-argument', `${name} contains invalid characters.`);
  return id;
}

function requireAmount(value: unknown, name: string, allowZero = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || (allowZero ? value < 0 : value <= 0)) {
    throw new HttpsError('invalid-argument', `${name} must be a ${allowZero ? 'non-negative' : 'positive'} number.`);
  }
  return value;
}

function requireMoney(value: unknown, name: string, allowZero = false): number {
  const amount = requireAmount(value, name, allowZero);
  if (amount > 1000000000 || Math.round(amount * 100) / 100 !== amount) {
    throw new HttpsError('invalid-argument', `${name} must be a currency amount with at most two decimal places.`);
  }
  return amount;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parsePaymentMethod(value: unknown): PaymentMethod {
  if (value === 'cash' || value === 'card' || value === 'other') return value;
  throw new HttpsError('invalid-argument', 'Choose cash, card, or other as the payment method.');
}

function parsePaymentStatus(value: unknown): PaymentStatus {
  if (value === 'paid' || value === 'unpaid') return value;
  throw new HttpsError('invalid-argument', 'Choose paid or unpaid as the payment status.');
}

function parseTimestamp(value: unknown, name: string): Timestamp {
  if (value instanceof Timestamp) return value;
  if (typeof value === 'string') {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return Timestamp.fromDate(date);
  }
  throw new HttpsError('invalid-argument', `${name} must be a valid date.`);
}

async function requireRoles(uid: string | undefined, roles: string[]): Promise<string> {
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to perform this operation.');
  const profile = await db.doc(`users/${uid}`).get();
  if (!profile.exists || profile.data()?.['active'] === false || !roles.includes(profile.data()?.['role'])) {
    throw new HttpsError('permission-denied', 'Your account does not have permission for this operation.');
  }
  return uid;
}

function parseSaleLines(value: unknown): SaleLine[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new HttpsError('invalid-argument', 'A sale must include between 1 and 50 medicine lines.');
  }
  const aggregated = new Map<string, number>();
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) throw new HttpsError('invalid-argument', 'A sale line is invalid.');
    const line = raw as Record<string, unknown>;
    const medicineId = requireDocumentId(line['medicineId'], 'Medicine ID');
    const quantity = requireAmount(line['quantity'], 'Quantity');
    if (!Number.isInteger(quantity) || quantity > 10000) throw new HttpsError('invalid-argument', 'Quantity must be a whole number up to 10,000.');
    aggregated.set(medicineId, (aggregated.get(medicineId) ?? 0) + quantity);
  }
  return Array.from(aggregated, ([medicineId, quantity]) => ({ medicineId, quantity }));
}

function parsePurchaseLines(value: unknown): PurchaseLine[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new HttpsError('invalid-argument', 'A purchase must include between 1 and 50 batch lines.');
  }
  const lines = value.map((raw) => {
    if (typeof raw !== 'object' || raw === null) throw new HttpsError('invalid-argument', 'A purchase line is invalid.');
    const line = raw as Record<string, unknown>;
    const quantity = requireAmount(line['quantity'], 'Quantity');
    if (!Number.isInteger(quantity) || quantity > 100000) throw new HttpsError('invalid-argument', 'Purchase quantity must be a whole number up to 100,000.');
    const manufacturingDate = parseTimestamp(line['manufacturingDate'], 'Manufacturing date');
    const expiryDate = parseTimestamp(line['expiryDate'], 'Expiry date');
    if (expiryDate.toMillis() <= Date.now() || manufacturingDate.toMillis() >= expiryDate.toMillis()) {
      throw new HttpsError('invalid-argument', 'The batch expiry must be in the future and after its manufacturing date.');
    }
    return {
      medicineId: requireDocumentId(line['medicineId'], 'Medicine ID'),
      batchNumber: requireString(line['batchNumber'], 'Batch number', 80),
      quantity,
      purchasePrice: requireMoney(line['purchasePrice'], 'Purchase price', true),
      sellingPrice: requireMoney(line['sellingPrice'], 'Selling price'),
      manufacturingDate,
      expiryDate
    };
  });
  const uniqueBatches = new Set<string>();
  for (const line of lines) {
    const key = `${line.medicineId}:${line.batchNumber}`;
    if (uniqueBatches.has(key)) throw new HttpsError('invalid-argument', 'A batch can appear only once in a purchase.');
    uniqueBatches.add(key);
  }
  return lines;
}

function parseReturnLines(value: unknown, itemName: string): ReturnLine[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new HttpsError('invalid-argument', `A return must include between 1 and 50 ${itemName} lines.`);
  }
  const seen = new Set<string>();
  return value.map((raw) => {
    if (typeof raw !== 'object' || raw === null) throw new HttpsError('invalid-argument', 'A return line is invalid.');
    const line = raw as Record<string, unknown>;
    const itemId = requireDocumentId(line['itemId'], 'Return item ID');
    const quantity = requireAmount(line['quantity'], 'Return quantity');
    if (!Number.isInteger(quantity) || quantity > 10000) throw new HttpsError('invalid-argument', 'Return quantity must be a whole number up to 10,000.');
    if (seen.has(itemId)) throw new HttpsError('invalid-argument', 'Each item may appear only once in a return.');
    seen.add(itemId);
    return { itemId, quantity };
  });
}

function timestampMillis(value: unknown): number | null {
  return value instanceof Timestamp ? value.toMillis() : null;
}

function expiryDateOf(batch: DocumentSnapshot<DocumentData>): Date | null {
  const value = batch.get('expiryDate');
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

export const createSale = onCall(async (request) => {
  const uid = await requireRoles(request.auth?.uid, ['admin', 'pharmacist', 'cashier']);
  const input = typeof request.data === 'object' && request.data !== null
    ? request.data as Record<string, unknown>
    : {};
  const lines = parseSaleLines(input['items']);
  const requestId = requireDocumentId(input['requestId'], 'Sale request ID');
  const discount = requireMoney(input['discount'] ?? 0, 'Discount', true);
  const paymentMethod = parsePaymentMethod(input['paymentMethod']);
  const paymentStatus = parsePaymentStatus(input['paymentStatus']);
  const customerId = input['customerId'] ? requireDocumentId(input['customerId'], 'Customer ID') : null;
  const saleRef = db.collection('sales').doc();
  const requestRef = db.doc(`users/${uid}/saleRequests/${requestId}`);
  const payloadHash = createHash('sha256').update(JSON.stringify({
    lines,
    customerId,
    discount,
    paymentMethod,
    paymentStatus
  })).digest('hex');
  const saleItemRefs = lines.map(() => db.collection('sale_items').doc());
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const result = await db.runTransaction(async (transaction) => {
    const previousRequest = await transaction.get(requestRef);
    if (previousRequest.exists) {
      if (previousRequest.get('payloadHash') !== payloadHash) {
        throw new HttpsError('already-exists', 'This sale attempt was already processed with different details. Review sales history before starting another sale.');
      }
      const previousResult = previousRequest.get('result');
      if (typeof previousResult !== 'object' || previousResult === null) {
        throw new HttpsError('internal', 'The previous sale receipt could not be recovered.');
      }
      return previousResult as {
        saleId: string;
        subtotal: number;
        discount: number;
        taxAmount: number;
        total: number;
        costOfGoods: number;
        profit: number;
        items: Array<{ medicineId: string; medicineName: string; quantity: number; unitPrice: number; lineTotal: number }>;
      };
    }

    const medicineData: Array<{ id: string; name: string; price: number; batches: QueryDocumentSnapshot<DocumentData>[]; quantity: number; revenue: number }> = [];
    for (const line of lines) {
      const medicineRef = db.doc(`medicines/${line.medicineId}`);
      const batchesQuery = db.collection('medicine_batches').where('medicineId', '==', line.medicineId);
      const [medicine, batchSnapshot] = await Promise.all([
        transaction.get(medicineRef),
        transaction.get(batchesQuery)
      ]);
      if (!medicine.exists || medicine.get('active') === false) {
        throw new HttpsError('not-found', `Medicine ${line.medicineId} is unavailable.`);
      }
      const price = medicine.get('sellingPrice');
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
        throw new HttpsError('failed-precondition', `${medicine.get('name') ?? 'Medicine'} has no valid selling price.`);
      }
      const batches = batchSnapshot.docs
        .filter((batch) => {
          const expiry = expiryDateOf(batch);
          return expiry !== null && expiry.getTime() >= startOfToday.getTime() && Number(batch.get('quantity')) > 0;
        })
        .sort((left, right) => (expiryDateOf(left)?.getTime() ?? 0) - (expiryDateOf(right)?.getTime() ?? 0));
      medicineData.push({
        id: line.medicineId,
        name: String(medicine.get('name') ?? 'Medicine'),
        price,
        batches,
        quantity: line.quantity,
        revenue: 0
      });
    }

    const settings = await transaction.get(db.doc('settings/pharmacy'));
    const customer = customerId ? await transaction.get(db.doc(`customers/${customerId}`)) : null;
    if (customerId && !customer?.exists) throw new HttpsError('not-found', 'The selected customer does not exist.');

    let subtotal = 0;
    let costOfGoods = 0;
    const allocations: Array<{ batch: QueryDocumentSnapshot<DocumentData>; itemIndex: number; quantity: number; unitCost: number; unitPrice: number }> = [];
    for (const item of medicineData) {
      let unallocated = item.quantity;
      const itemIndex = medicineData.indexOf(item);
      for (const batch of item.batches) {
        if (unallocated === 0) break;
        const stock = Number(batch.get('quantity'));
        const take = Math.min(stock, unallocated);
        const unitCost = batch.get('purchasePrice');
        if (typeof unitCost !== 'number' || !Number.isFinite(unitCost) || unitCost < 0) {
          throw new HttpsError('failed-precondition', `Batch ${batch.get('batchNumber') ?? batch.id} has no valid purchase cost.`);
        }
        const batchPrice = batch.get('sellingPrice');
        const unitPrice = typeof batchPrice === 'number' && Number.isFinite(batchPrice) && batchPrice > 0
          ? batchPrice
          : item.price;
        allocations.push({ batch, itemIndex, quantity: take, unitCost, unitPrice });
        costOfGoods += take * unitCost;
        item.revenue += take * unitPrice;
        unallocated -= take;
      }
      if (unallocated > 0) {
        throw new HttpsError('failed-precondition', `Insufficient unexpired stock for ${item.name}.`);
      }
    }
    const lineTotals = medicineData.map((item) => roundMoney(item.revenue));
    subtotal = roundMoney(lineTotals.reduce((sum, total) => sum + total, 0));
    if (allocations.length > 200) throw new HttpsError('resource-exhausted', 'This sale uses too many separate batches.');
    if (discount > subtotal) throw new HttpsError('invalid-argument', 'Discount cannot exceed the sale subtotal.');
    const taxRateValue = settings.exists ? settings.get('taxRate') ?? 0 : 0;
    if (typeof taxRateValue !== 'number' || !Number.isFinite(taxRateValue) || taxRateValue < 0 || taxRateValue > 100) {
      throw new HttpsError('failed-precondition', 'The configured tax rate must be between 0 and 100 percent.');
    }
    const taxRate = taxRateValue;
    const taxableAmount = subtotal - discount;
    const taxAmount = roundMoney(taxableAmount * taxRate / 100);
    costOfGoods = roundMoney(costOfGoods);
    const total = roundMoney(taxableAmount + taxAmount);
    const profit = roundMoney(taxableAmount - costOfGoods);

    transaction.create(saleRef, {
      customerId,
      customerName: customer?.get('name') ?? null,
      createdBy: uid,
      requestId,
      createdAt: FieldValue.serverTimestamp(),
      subtotal,
      discount,
      taxRate,
      taxAmount,
      total,
      costOfGoods,
      profit,
      paymentMethod,
      paymentStatus,
      status: 'completed',
      itemCount: lines.reduce((sum, line) => sum + line.quantity, 0)
    });

    lines.forEach((line, index) => {
      const medicine = medicineData[index];
      transaction.create(saleItemRefs[index], {
        saleId: saleRef.id,
        medicineId: medicine.id,
        medicineName: medicine.name,
        quantity: medicine.quantity,
        unitPrice: lineTotals[index] / medicine.quantity,
        lineTotal: lineTotals[index],
        batchAllocations: allocations
          .filter((allocation) => allocation.itemIndex === index)
          .map(({ batch, quantity, unitCost, unitPrice }) => ({
            batchId: batch.id,
            batchNumber: String(batch.get('batchNumber') ?? batch.id),
            quantity,
            unitCost,
            unitPrice
          }))
      });
    });

    allocations.forEach(({ batch, itemIndex, quantity }) => {
      const item = medicineData[itemIndex];
      const movementRef = db.collection('stock_movements').doc();
      transaction.update(batch.ref, { quantity: Number(batch.get('quantity')) - quantity, updatedAt: FieldValue.serverTimestamp() });
      transaction.create(movementRef, {
        type: 'sale',
        saleId: saleRef.id,
        batchId: batch.id,
        medicineId: item.id,
        quantity: -quantity,
        createdBy: uid,
        createdAt: FieldValue.serverTimestamp()
      });
    });

    const response = {
      saleId: saleRef.id,
      subtotal,
      discount,
      taxAmount,
      total,
      costOfGoods,
      profit,
      items: medicineData.map((item, index) => ({
        medicineId: item.id,
        medicineName: item.name,
        quantity: item.quantity,
        unitPrice: lineTotals[index] / item.quantity,
        lineTotal: lineTotals[index]
      }))
    };
    transaction.create(requestRef, { payloadHash, result: response, createdAt: FieldValue.serverTimestamp() });
    return response;
  });

  return result;
});

export const receivePurchase = onCall(async (request) => {
  const uid = await requireRoles(request.auth?.uid, ['admin', 'pharmacist', 'inventoryManager']);
  const input = typeof request.data === 'object' && request.data !== null
    ? request.data as Record<string, unknown>
    : {};
  const supplierId = requireDocumentId(input['supplierId'], 'Supplier ID');
  const invoiceNumber = requireString(input['invoiceNumber'], 'Invoice number', 100);
  const paymentMethod = parsePaymentMethod(input['paymentMethod']);
  const paymentStatus = parsePaymentStatus(input['paymentStatus']);
  const lines = parsePurchaseLines(input['items']);
  const purchaseRef = db.collection('purchases').doc();
  const invoiceKey = createHash('sha256').update(`${supplierId}:${invoiceNumber.toLowerCase()}`).digest('hex');
  const invoiceKeyRef = db.doc(`supplier_invoice_keys/${invoiceKey}`);
  const itemRefs = lines.map(() => db.collection('purchase_items').doc());

  return db.runTransaction(async (transaction) => {
    const supplier = await transaction.get(db.doc(`suppliers/${supplierId}`));
    if (!supplier.exists) throw new HttpsError('not-found', 'The selected supplier does not exist.');
    const [invoiceKeySnapshot, settings] = await Promise.all([
      transaction.get(invoiceKeyRef),
      transaction.get(db.doc('settings/pharmacy'))
    ]);
    if (invoiceKeySnapshot.exists) throw new HttpsError('already-exists', 'This supplier invoice has already been received.');

    const medicineSnapshots: Array<DocumentSnapshot<DocumentData>> = [];
    const batchSnapshots: Array<QueryDocumentSnapshot<DocumentData>[]> = [];
    for (const line of lines) {
      const [medicine, existingBatches] = await Promise.all([
        transaction.get(db.doc(`medicines/${line.medicineId}`)),
        transaction.get(db.collection('medicine_batches').where('medicineId', '==', line.medicineId))
      ]);
      if (!medicine.exists || medicine.get('active') === false) {
        throw new HttpsError('not-found', `Medicine ${line.medicineId} is unavailable.`);
      }
      medicineSnapshots.push(medicine);
      batchSnapshots.push(existingBatches.docs);
    }

    const total = roundMoney(lines.reduce((sum, line) => sum + line.quantity * line.purchasePrice, 0));
    const minimumStockValue = settings.exists ? settings.get('lowStockThreshold') ?? 10 : 10;
    if (typeof minimumStockValue !== 'number' || !Number.isInteger(minimumStockValue) || minimumStockValue < 0) {
      throw new HttpsError('failed-precondition', 'The configured low-stock threshold must be a non-negative whole number.');
    }
    const minimumStock = minimumStockValue;
    const matchingBatches = lines.map((line, index) => batchSnapshots[index].find((batch) => batch.get('batchNumber') === line.batchNumber));
    matchingBatches.forEach((existing, index) => {
      if (!existing) return;
      const line = lines[index];
      if (existing.get('purchasePrice') !== line.purchasePrice
        || timestampMillis(existing.get('expiryDate')) !== line.expiryDate.toMillis()) {
        throw new HttpsError('failed-precondition', `Batch ${line.batchNumber} already exists with different expiry or cost details.`);
      }
    });

    transaction.create(purchaseRef, {
      supplierId,
      supplierName: supplier.get('name') ?? null,
      invoiceNumber,
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp(),
      total,
      paymentMethod,
      paymentStatus,
      status: 'received',
      itemCount: lines.reduce((sum, line) => sum + line.quantity, 0)
    });
    transaction.create(invoiceKeyRef, {
      supplierId,
      invoiceNumber,
      purchaseId: purchaseRef.id,
      createdAt: FieldValue.serverTimestamp()
    });

    lines.forEach((line, index) => {
      const medicine = medicineSnapshots[index];
      const existing = matchingBatches[index];
      const batchRef = existing?.ref ?? db.collection('medicine_batches').doc();
      if (existing) {
        transaction.update(batchRef, {
          quantity: Number(existing.get('quantity')) + line.quantity,
          sellingPrice: line.sellingPrice,
          updatedAt: FieldValue.serverTimestamp()
        });
      } else {
        transaction.create(batchRef, {
          medicineId: line.medicineId,
          medicineName: medicine?.get('name') ?? '',
          batchNumber: line.batchNumber,
          quantity: line.quantity,
          purchasePrice: line.purchasePrice,
          sellingPrice: line.sellingPrice,
          manufacturingDate: line.manufacturingDate,
          expiryDate: line.expiryDate,
          minimumStock,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        });
      }
      transaction.create(itemRefs[index], {
        purchaseId: purchaseRef.id,
        medicineId: line.medicineId,
        medicineName: medicine?.get('name') ?? '',
        batchId: batchRef.id,
        batchNumber: line.batchNumber,
        quantity: line.quantity,
        purchasePrice: line.purchasePrice,
        sellingPrice: line.sellingPrice,
        expiryDate: line.expiryDate,
        lineTotal: line.quantity * line.purchasePrice
      });
      transaction.create(db.collection('stock_movements').doc(), {
        type: 'purchase',
        purchaseId: purchaseRef.id,
        batchId: batchRef.id,
        medicineId: line.medicineId,
        quantity: line.quantity,
        createdBy: uid,
        createdAt: FieldValue.serverTimestamp()
      });
    });

    return { purchaseId: purchaseRef.id, total };
  });
});

export const createSalesReturn = onCall(async (request) => {
  const uid = await requireRoles(request.auth?.uid, ['admin', 'pharmacist', 'cashier']);
  const input = typeof request.data === 'object' && request.data !== null
    ? request.data as Record<string, unknown>
    : {};
  const saleId = requireDocumentId(input['saleId'], 'Sale ID');
  const reason = requireString(input['reason'], 'Return reason', 500);
  const lines = parseReturnLines(input['items'], 'sale item');
  const requestId = requireDocumentId(input['requestId'], 'Return request ID');
  const returnRef = db.collection('returns').doc();
  const requestRef = db.doc(`users/${uid}/returnRequests/${requestId}`);
  const saleRef = db.doc(`sales/${saleId}`);
  const payloadHash = createHash('sha256').update(JSON.stringify({ type: 'sale', saleId, reason, lines })).digest('hex');

  return db.runTransaction(async (transaction) => {
    const previousRequest = await transaction.get(requestRef);
    if (previousRequest.exists) {
      if (previousRequest.get('payloadHash') !== payloadHash) {
        throw new HttpsError('already-exists', 'This return attempt was already processed with different details.');
      }
      const previousResult = previousRequest.get('result');
      if (typeof previousResult !== 'object' || previousResult === null) {
        throw new HttpsError('internal', 'The previous return receipt could not be recovered.');
      }
      return previousResult as { returnId: string; refundAmount: number; status: string };
    }

    const [sale, saleItemSnapshot, priorReturns] = await Promise.all([
      transaction.get(saleRef),
      transaction.get(db.collection('sale_items').where('saleId', '==', saleId)),
      transaction.get(db.collection('returns').where('saleId', '==', saleId))
    ]);
    if (!sale.exists || sale.get('status') !== 'completed') throw new HttpsError('not-found', 'The completed sale does not exist.');

    const saleItems = new Map(saleItemSnapshot.docs.map((item) => [item.id, item]));
    const priorLines = new Map<string, number>();
    for (const prior of priorReturns.docs) {
      if (prior.get('type') !== 'sale' || prior.get('status') === 'rejected') continue;
      const priorItems = prior.get('items');
      if (!Array.isArray(priorItems)) continue;
      for (const item of priorItems) {
        if (typeof item === 'object' && item !== null && typeof item['saleItemId'] === 'string') {
          priorLines.set(item['saleItemId'], (priorLines.get(item['saleItemId']) ?? 0) + Number(item['quantity'] ?? 0));
        }
      }
    }

    const returnItems: Array<Record<string, unknown>> = [];
    for (const requested of lines) {
      const saleItem = saleItems.get(requested.itemId);
      if (!saleItem) throw new HttpsError('not-found', 'A selected sale item does not belong to this sale.');
      const soldQuantity = saleItem.get('quantity');
      const priorQuantity = priorLines.get(requested.itemId) ?? 0;
      if (typeof soldQuantity !== 'number' || requested.quantity + priorQuantity > soldQuantity) {
        throw new HttpsError('failed-precondition', `Return quantity exceeds the unreturned quantity for ${saleItem.get('medicineName') ?? 'an item'}.`);
      }

      const allocations = saleItem.get('batchAllocations');
      const returnedBatchQuantities = new Map<string, number>();
      for (const prior of priorReturns.docs) {
        if (prior.get('type') !== 'sale' || prior.get('status') === 'rejected') continue;
        const priorItems = prior.get('items');
        if (!Array.isArray(priorItems)) continue;
        for (const item of priorItems) {
          if (typeof item !== 'object' || item === null || item['saleItemId'] !== requested.itemId || !Array.isArray(item['batchAllocations'])) continue;
          for (const allocation of item['batchAllocations']) {
            if (typeof allocation === 'object' && allocation !== null && typeof allocation['batchId'] === 'string') {
              returnedBatchQuantities.set(allocation['batchId'], (returnedBatchQuantities.get(allocation['batchId']) ?? 0) + Number(allocation['quantity'] ?? 0));
            }
          }
        }
      }

      let remaining = requested.quantity;
      const returnAllocations: Array<Record<string, unknown>> = [];
      if (Array.isArray(allocations)) {
        for (const allocation of allocations) {
          if (remaining === 0) break;
          if (typeof allocation !== 'object' || allocation === null || typeof allocation['batchId'] !== 'string') continue;
          const available = Number(allocation['quantity']) - (returnedBatchQuantities.get(allocation['batchId']) ?? 0);
          const take = Math.min(Math.max(0, available), remaining);
          if (take > 0) {
            returnAllocations.push({ ...allocation, quantity: take });
            remaining -= take;
          }
        }
      }
      if (remaining > 0 && Array.isArray(allocations)) {
        throw new HttpsError('failed-precondition', 'The original batch allocation for this item is inconsistent; do not restock it.');
      }

      const unitPrice = Number(saleItem.get('unitPrice'));
      const grossAmount = returnAllocations.length
        ? roundMoney(returnAllocations.reduce((sum, allocation) => sum + Number(allocation['unitPrice']) * Number(allocation['quantity']), 0))
        : roundMoney(unitPrice * requested.quantity);
      const subtotal = Number(sale.get('subtotal'));
      const discount = Number(sale.get('discount') ?? 0);
      const taxRate = Number(sale.get('taxRate') ?? 0);
      const returnCost = returnAllocations.length
        ? roundMoney(returnAllocations.reduce((sum, allocation) => sum + Number(allocation['unitCost']) * Number(allocation['quantity']), 0))
        : roundMoney(Number(sale.get('costOfGoods') ?? 0) * grossAmount / subtotal);
      if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(subtotal) || subtotal <= 0
        || !Number.isFinite(discount) || !Number.isFinite(taxRate) || !Number.isFinite(returnCost)) {
        throw new HttpsError('failed-precondition', 'The original sale totals are invalid and cannot be refunded automatically.');
      }
      const allocatedDiscount = grossAmount * discount / subtotal;
      const refundAmount = roundMoney((grossAmount - allocatedDiscount) * (1 + taxRate / 100));
      returnItems.push({
        saleItemId: requested.itemId,
        medicineId: saleItem.get('medicineId'),
        medicineName: saleItem.get('medicineName'),
        quantity: requested.quantity,
        grossAmount,
        returnCost,
        profitAdjustment: roundMoney(grossAmount - allocatedDiscount - returnCost),
        refundAmount,
        batchAllocations: returnAllocations
      });
    }

    const refundAmount = roundMoney(returnItems.reduce((sum, item) => sum + Number(item['refundAmount']), 0));
    transaction.create(returnRef, {
      type: 'sale',
      saleId,
      customerId: sale.get('customerId') ?? null,
      reason,
      items: returnItems,
      refundAmount,
      status: 'pending_inspection',
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp()
    });
    const result = { returnId: returnRef.id, refundAmount, status: 'pending_inspection' };
    transaction.create(requestRef, { payloadHash, result, createdAt: FieldValue.serverTimestamp() });
    return result;
  });
});

export const inspectSalesReturn = onCall(async (request) => {
  const uid = await requireRoles(request.auth?.uid, ['admin', 'pharmacist', 'inventoryManager']);
  const input = typeof request.data === 'object' && request.data !== null
    ? request.data as Record<string, unknown>
    : {};
  const returnId = requireDocumentId(input['returnId'], 'Return ID');
  const decision = input['decision'];
  if (decision !== 'restock' && decision !== 'quarantine' && decision !== 'reject') {
    throw new HttpsError('invalid-argument', 'Choose restock, quarantine, or reject after inspection.');
  }
  const inspectionNote = requireString(input['inspectionNote'], 'Inspection note', 500);
  const returnRef = db.doc(`returns/${returnId}`);

  return db.runTransaction(async (transaction) => {
    const record = await transaction.get(returnRef);
    if (!record.exists || record.get('type') !== 'sale') throw new HttpsError('not-found', 'The sales return does not exist.');
    if (record.get('status') !== 'pending_inspection') throw new HttpsError('failed-precondition', 'This return has already been inspected.');
    const items = record.get('items');
    if (!Array.isArray(items)) throw new HttpsError('failed-precondition', 'The return item details are invalid.');
    const allocations = items.flatMap((item) => typeof item === 'object' && item !== null && Array.isArray(item['batchAllocations'])
      ? item['batchAllocations']
      : []);
    const batches = new Map<string, DocumentSnapshot<DocumentData>>();
    if (decision === 'restock') {
      for (const allocation of allocations) {
        if (typeof allocation !== 'object' || allocation === null || typeof allocation['batchId'] !== 'string') {
          throw new HttpsError('failed-precondition', 'The original batch allocation is missing; quarantine this return instead.');
        }
        const batchId = requireDocumentId(allocation['batchId'], 'Batch ID');
        if (!batches.has(batchId)) batches.set(batchId, await transaction.get(db.doc(`medicine_batches/${batchId}`)));
      }
      for (const [batchId, batch] of batches) {
        if (!batch.exists) throw new HttpsError('failed-precondition', `Original batch ${batchId} no longer exists.`);
        const expiry = expiryDateOf(batch);
        if (!expiry || expiry.getTime() < Date.now()) {
          throw new HttpsError('failed-precondition', `Batch ${batch.get('batchNumber') ?? batchId} is expired or has no valid expiry; quarantine it instead.`);
        }
      }
    }

    if (decision === 'restock') {
      for (const allocation of allocations) {
        const batchId = String(allocation['batchId']);
        const batch = batches.get(batchId)!;
        const quantity = allocation['quantity'];
        if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0) {
          throw new HttpsError('failed-precondition', 'A returned batch quantity is invalid.');
        }
        transaction.update(batch.ref, { quantity: Number(batch.get('quantity')) + quantity, updatedAt: FieldValue.serverTimestamp() });
        transaction.create(db.collection('stock_movements').doc(), {
          type: 'sale_return',
          returnId,
          saleId: record.get('saleId'),
          batchId,
          medicineId: batch.get('medicineId'),
          quantity,
          createdBy: uid,
          createdAt: FieldValue.serverTimestamp()
        });
      }
    }
    const status = decision === 'reject' ? 'rejected' : decision === 'restock' ? 'approved_restock' : 'approved_quarantine';
    transaction.update(returnRef, {
      status,
      refundAmount: decision === 'reject' ? 0 : record.get('refundAmount'),
      inspectedBy: uid,
      inspectedAt: FieldValue.serverTimestamp(),
      inspectionNote,
      stockDisposition: decision
    });
    return { returnId, status, refundAmount: decision === 'reject' ? 0 : record.get('refundAmount') };
  });
});

export const createPurchaseReturn = onCall(async (request) => {
  const uid = await requireRoles(request.auth?.uid, ['admin', 'pharmacist', 'inventoryManager']);
  const input = typeof request.data === 'object' && request.data !== null
    ? request.data as Record<string, unknown>
    : {};
  const purchaseId = requireDocumentId(input['purchaseId'], 'Purchase ID');
  const reason = requireString(input['reason'], 'Return reason', 500);
  const lines = parseReturnLines(input['items'], 'purchase item');
  const requestId = requireDocumentId(input['requestId'], 'Return request ID');
  const returnRef = db.collection('returns').doc();
  const requestRef = db.doc(`users/${uid}/returnRequests/${requestId}`);
  const payloadHash = createHash('sha256').update(JSON.stringify({ type: 'purchase', purchaseId, reason, lines })).digest('hex');

  return db.runTransaction(async (transaction) => {
    const previousRequest = await transaction.get(requestRef);
    if (previousRequest.exists) {
      if (previousRequest.get('payloadHash') !== payloadHash) {
        throw new HttpsError('already-exists', 'This return attempt was already processed with different details.');
      }
      const previousResult = previousRequest.get('result');
      if (typeof previousResult !== 'object' || previousResult === null) {
        throw new HttpsError('internal', 'The previous return receipt could not be recovered.');
      }
      return previousResult as { returnId: string; refundAmount: number; status: string };
    }

    const [purchase, purchaseItemSnapshot, priorReturns] = await Promise.all([
      transaction.get(db.doc(`purchases/${purchaseId}`)),
      transaction.get(db.collection('purchase_items').where('purchaseId', '==', purchaseId)),
      transaction.get(db.collection('returns').where('purchaseId', '==', purchaseId))
    ]);
    if (!purchase.exists || purchase.get('status') !== 'received') throw new HttpsError('not-found', 'The received purchase does not exist.');
    const purchaseItems = new Map(purchaseItemSnapshot.docs.map((item) => [item.id, item]));
    const priorQuantities = new Map<string, number>();
    for (const prior of priorReturns.docs) {
      if (prior.get('type') !== 'purchase') continue;
      const priorLines = prior.get('items');
      if (!Array.isArray(priorLines)) continue;
      for (const item of priorLines) {
        if (typeof item === 'object' && item !== null && typeof item['purchaseItemId'] === 'string') {
          priorQuantities.set(item['purchaseItemId'], (priorQuantities.get(item['purchaseItemId']) ?? 0) + Number(item['quantity'] ?? 0));
        }
      }
    }

    const prepared: Array<{ item: DocumentSnapshot<DocumentData>; batch: DocumentSnapshot<DocumentData>; quantity: number }> = [];
    for (const line of lines) {
      const item = purchaseItems.get(line.itemId);
      if (!item) throw new HttpsError('not-found', 'A selected purchase item does not belong to this purchase.');
      if (line.quantity + (priorQuantities.get(line.itemId) ?? 0) > Number(item.get('quantity'))) {
        throw new HttpsError('failed-precondition', `Return quantity exceeds the unreturned quantity for ${item.get('medicineName') ?? 'an item'}.`);
      }
      const batchId = requireDocumentId(item.get('batchId'), 'Batch ID');
      const batch = await transaction.get(db.doc(`medicine_batches/${batchId}`));
      if (!batch.exists || !Number.isInteger(batch.get('quantity')) || Number(batch.get('quantity')) < line.quantity) {
        throw new HttpsError('failed-precondition', `Insufficient on-hand stock in batch ${item.get('batchNumber') ?? batchId} to return.`);
      }
      prepared.push({ item, batch, quantity: line.quantity });
    }

    const returnItems = prepared.map(({ item, batch, quantity }) => ({
      purchaseItemId: item.id,
      medicineId: item.get('medicineId'),
      medicineName: item.get('medicineName'),
      batchId: batch.id,
      batchNumber: item.get('batchNumber'),
      quantity,
      unitCost: item.get('purchasePrice'),
      refundAmount: roundMoney(quantity * Number(item.get('purchasePrice')))
    }));
    const refundAmount = roundMoney(returnItems.reduce((sum, item) => sum + Number(item.refundAmount), 0));
    transaction.create(returnRef, {
      type: 'purchase',
      purchaseId,
      supplierId: purchase.get('supplierId'),
      supplierName: purchase.get('supplierName'),
      reason,
      items: returnItems,
      refundAmount,
      status: 'submitted',
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp()
    });
    prepared.forEach(({ item, batch, quantity }) => {
      transaction.update(batch.ref, { quantity: Number(batch.get('quantity')) - quantity, updatedAt: FieldValue.serverTimestamp() });
      transaction.create(db.collection('stock_movements').doc(), {
        type: 'purchase_return',
        returnId: returnRef.id,
        purchaseId,
        batchId: batch.id,
        medicineId: item.get('medicineId'),
        quantity: -quantity,
        createdBy: uid,
        createdAt: FieldValue.serverTimestamp()
      });
    });
    const result = { returnId: returnRef.id, refundAmount, status: 'submitted' };
    transaction.create(requestRef, { payloadHash, result, createdAt: FieldValue.serverTimestamp() });
    return result;
  });
});

export const createStaffAccount = onCall(async (request) => {
  await requireRoles(request.auth?.uid, ['admin']);
  const input = typeof request.data === 'object' && request.data !== null
    ? request.data as Record<string, unknown>
    : {};
  const name = requireString(input['name'], 'Name');
  const email = requireString(input['email'], 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  const role = input['role'];
  if (role !== 'admin' && role !== 'pharmacist' && role !== 'cashier' && role !== 'inventoryManager') {
    throw new HttpsError('invalid-argument', 'Choose an allowed pharmacy staff role.');
  }
  const phone = typeof input['phone'] === 'string' ? input['phone'].trim().slice(0, 40) : '';
  const identity = await getAuth().createUser({
    email,
    displayName: name,
    password: randomBytes(32).toString('base64url')
  });
  try {
    await db.doc(`users/${identity.uid}`).create({
      id: identity.uid,
      name,
      email,
      phone,
      role,
      active: true,
      createdAt: Date.now()
    });
  } catch (error) {
    await getAuth().deleteUser(identity.uid);
    console.error('Unable to create staff profile; removed the temporary Firebase Auth account.', error);
    throw new HttpsError('internal', 'The staff profile could not be created; the incomplete sign-in account was removed.');
  }
  return { uid: identity.uid, email };
});

export const setStaffAccount = onCall(async (request) => {
  const actorUid = await requireRoles(request.auth?.uid, ['admin']);
  const input = typeof request.data === 'object' && request.data !== null
    ? request.data as Record<string, unknown>
    : {};
  const uid = requireDocumentId(input['uid'], 'Staff account ID');
  const role = input['role'];
  const active = input['active'];
  if (role !== 'admin' && role !== 'pharmacist' && role !== 'cashier' && role !== 'inventoryManager') {
    throw new HttpsError('invalid-argument', 'Choose an allowed pharmacy staff role.');
  }
  if (typeof active !== 'boolean') throw new HttpsError('invalid-argument', 'Account status must be enabled or disabled.');
  if (uid === actorUid && (!active || role !== 'admin')) {
    throw new HttpsError('failed-precondition', 'You cannot disable or demote your own administrator account.');
  }
  const accountRef = db.doc(`users/${uid}`);
  const updated = await db.runTransaction(async (transaction) => {
    const account = await transaction.get(accountRef);
    if (!account.exists || account.get('role') === 'customer') {
      throw new HttpsError('not-found', 'The staff account does not exist.');
    }
    if (account.get('role') === 'admin' && account.get('active') !== false && (!active || role !== 'admin')) {
      const enabledAdmins = await transaction.get(db.collection('users')
        .where('role', '==', 'admin').where('active', '==', true));
      if (enabledAdmins.docs.filter((document) => document.id !== uid).length === 0) {
        throw new HttpsError('failed-precondition', 'At least one enabled administrator must remain.');
      }
    }
    transaction.update(accountRef, { role, active, updatedAt: FieldValue.serverTimestamp() });
    return { email: String(account.get('email') ?? '') };
  });
  await getAuth().updateUser(uid, { disabled: !active });
  return { uid, ...updated };
});

export const adjustStock = onCall(async (request) => {
  const uid = await requireRoles(request.auth?.uid, ['admin', 'pharmacist', 'inventoryManager']);
  const input = typeof request.data === 'object' && request.data !== null
    ? request.data as Record<string, unknown>
    : {};
  const batchId = requireDocumentId(input['batchId'], 'Batch ID');
  const quantityChange = input['quantityChange'];
  const reason = requireString(input['reason'], 'Adjustment reason', 250);
  if (typeof quantityChange !== 'number' || !Number.isInteger(quantityChange) || quantityChange === 0 || Math.abs(quantityChange) > 100000) {
    throw new HttpsError('invalid-argument', 'Stock adjustment must be a non-zero whole number up to 100,000 units.');
  }
  const batchRef = db.doc(`medicine_batches/${batchId}`);
  const movementRef = db.collection('stock_movements').doc();
  return db.runTransaction(async (transaction) => {
    const batch = await transaction.get(batchRef);
    if (!batch.exists) throw new HttpsError('not-found', 'The selected medicine batch does not exist.');
    const currentQuantity = batch.get('quantity');
    if (typeof currentQuantity !== 'number' || !Number.isInteger(currentQuantity) || currentQuantity < 0) {
      throw new HttpsError('failed-precondition', 'The existing batch quantity is invalid and requires reconciliation.');
    }
    const quantity = currentQuantity + quantityChange;
    if (quantity < 0) throw new HttpsError('failed-precondition', 'Stock cannot be adjusted below zero.');
    transaction.update(batchRef, { quantity, updatedAt: FieldValue.serverTimestamp() });
    transaction.create(movementRef, {
      type: 'adjustment',
      batchId,
      medicineId: batch.get('medicineId'),
      quantity: quantityChange,
      reason,
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp()
    });
    return { batchId, quantity };
  });
});
