import { Injectable } from '@angular/core';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import type { Order, OrderItem } from '../models/order.model';
import { FirebaseService } from './firebase.service';
import { isStorefrontMedicineSellable } from './storefront-catalogue';

type OrderRequestItem = Pick<OrderItem, 'medicineId' | 'quantity'>;

@Injectable({ providedIn: 'root' })
export class OrderService {
  constructor(private firebase: FirebaseService) {}

  async placeOrder(userId: string, items: OrderRequestItem[]): Promise<Order> {
    const { store, uid } = this.requireUser(userId);
    if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
      throw new Error('An order must contain between 1 and 50 medicines.');
    }

    const seen = new Set<string>();
    const medicines = await Promise.all(items.map(async (item) => {
      if (!item || typeof item.medicineId !== 'string' || !item.medicineId.trim() || item.medicineId.includes('/')) {
        throw new Error('An order contains an invalid medicine.');
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
        throw new Error('Each medicine quantity must be a whole number between 1 and 99.');
      }
      if (seen.has(item.medicineId)) throw new Error('An order cannot contain duplicate medicine lines.');
      seen.add(item.medicineId);

      const snapshot = await getDoc(doc(store, 'medicines', item.medicineId));
      const data = snapshot.data();
      const price = data?.['sellingPrice'];
      const name = data?.['name'];
      if (!snapshot.exists() || !isStorefrontMedicineSellable(data)) throw new Error('A medicine in your order is no longer available.');
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price > Number.MAX_SAFE_INTEGER
        || typeof name !== 'string' || !name.trim()) {
        throw new Error('A medicine in your order has invalid catalogue details.');
      }
      return { medicineId: item.medicineId, medicineName: name.trim(), quantity: item.quantity, price };
    }));

    const totalAmount = medicines.reduce((total, item) => total + item.price * item.quantity, 0);
    if (!Number.isFinite(totalAmount)) throw new Error('The order total is invalid.');
    const order: Order = {
      id: crypto.randomUUID(),
      userId: uid,
      medicines,
      totalAmount,
      status: 'pending',
      createdAt: Date.now()
    };
    await setDoc(doc(store, 'users', uid, 'orders', order.id), order);
    return order;
  }

  async getOrdersForUser(userId: string): Promise<Order[]> {
    const { store, uid } = this.requireUser(userId);
    const snapshot = await getDocs(collection(store, 'users', uid, 'orders'));
    return snapshot.docs.map((entry) => this.toOrder(entry.id, uid, entry.data()));
  }

  async getOrderForUser(userId: string, orderId: string): Promise<Order | null> {
    const { store, uid } = this.requireUser(userId);
    this.validateOrderId(orderId);
    const snapshot = await getDoc(doc(store, 'users', uid, 'orders', orderId));
    return snapshot.exists() ? this.toOrder(snapshot.id, uid, snapshot.data()) : null;
  }

  private toOrder(id: string, userId: string, data: Record<string, unknown>): Order {
    if (data['userId'] !== userId || !Array.isArray(data['medicines']) || typeof data['totalAmount'] !== 'number'
      || !Number.isFinite(data['totalAmount']) || typeof data['createdAt'] !== 'number'
      || !this.isOrderStatus(data['status'])) {
      throw new Error('An order contains invalid data.');
    }
    const medicines = data['medicines'].map((item) => {
      if (!item || typeof item !== 'object') throw new Error('An order contains invalid data.');
      const line = item as Record<string, unknown>;
      if (typeof line['medicineId'] !== 'string' || !line['medicineId'] || !Number.isInteger(line['quantity'])
        || (line['quantity'] as number) < 1 || (line['quantity'] as number) > 99
        || typeof line['price'] !== 'number' || !Number.isFinite(line['price']) || line['price'] < 0
        || (line['medicineName'] !== undefined && typeof line['medicineName'] !== 'string')) {
        throw new Error('An order contains invalid data.');
      }
      return line as unknown as OrderItem;
    });
    return {
      id,
      userId,
      medicines,
      totalAmount: data['totalAmount'],
      status: data['status'] as Order['status'],
      createdAt: data['createdAt']
    };
  }

  private requireUser(userId: string) {
    this.firebase.requireConfigured();
    const auth = this.firebase.auth();
    const store = this.firebase.firestore();
    if (!auth?.currentUser || !store) throw new Error('Please sign in to access your orders.');
    if (!userId || userId !== auth.currentUser.uid) throw new Error('You can only access your own orders.');
    return { store, uid: auth.currentUser.uid };
  }

  private validateOrderId(orderId: string): void {
    if (typeof orderId !== 'string' || !orderId.trim() || orderId.includes('/')) throw new Error('Order ID is invalid.');
  }

  private isOrderStatus(status: unknown): status is Order['status'] {
    return status === 'pending' || status === 'processing' || status === 'shipped'
      || status === 'delivered' || status === 'cancelled';
  }
}
