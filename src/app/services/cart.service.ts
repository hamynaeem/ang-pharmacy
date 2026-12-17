import { Injectable, computed, signal, type Signal } from '@angular/core';
import { collection, deleteDoc, doc, getDoc, getDocs, runTransaction, writeBatch } from 'firebase/firestore';
import type { CartItem } from '../models/cart.model';
import { FirebaseService } from './firebase.service';
import { SessionService } from './session.service';
import { isStorefrontMedicineSellable } from './storefront-catalogue';

export interface CartItemDetails extends CartItem {
  medicine: {
    id: string;
    medicineName: string;
    price: number;
    brandName?: string;
    category?: string;
    description?: string;
  } | null;
}

@Injectable({ providedIn: 'root' })
export class CartService {
  private _items = signal<CartItem[]>([]);
  private itemsUserId: string | null = null;
  items: Signal<CartItem[]>;

  constructor(private firebase: FirebaseService, private session: SessionService) {
    this.items = computed(() => {
      const userId = this.session.currentUser()?.id;
      return userId && userId === this.itemsUserId ? this._items() : [];
    });
  }

  async loadForUser(userId: string): Promise<void> {
    const { store, uid } = this.requireUser(userId);
    this._items.set([]);
    const snapshot = await getDocs(collection(store, 'users', uid, 'cart'));
    if (this.firebase.auth()?.currentUser?.uid === uid) {
      this._items.set(snapshot.docs.map((entry) => this.toCartItem(entry.id, uid, entry.data())));
      this.itemsUserId = uid;
    }
  }

  async addToCart(userId: string, medicineId: string, quantity = 1): Promise<void> {
    const { store, uid } = this.requireUser(userId);
    this.validateId(medicineId, 'Medicine');
    this.validateQuantity(quantity);
    await this.requireActiveMedicine(store, medicineId);

    const itemRef = doc(store, 'users', uid, 'cart', medicineId);
    await runTransaction(store, async (transaction) => {
      const current = await transaction.get(itemRef);
      const existing = current.exists() ? current.get('quantity') : 0;
      if (!Number.isInteger(existing) || existing < 0 || existing + quantity > 99) {
        throw new Error('Cart quantity cannot exceed 99 per medicine.');
      }
      transaction.set(itemRef, { id: medicineId, userId: uid, medicineId, quantity: existing + quantity });
    });
    await this.loadForUser(uid);
  }

  async removeFromCart(id: string, userId: string): Promise<void> {
    const { store, uid } = this.requireUser(userId);
    this.validateId(id, 'Cart item');
    await deleteDoc(doc(store, 'users', uid, 'cart', id));
    await this.loadForUser(uid);
  }

  async clearCartForUser(userId: string): Promise<void> {
    const { store, uid } = this.requireUser(userId);
    const snapshot = await getDocs(collection(store, 'users', uid, 'cart'));
    for (let start = 0; start < snapshot.docs.length; start += 450) {
      const batch = writeBatch(store);
      snapshot.docs.slice(start, start + 450).forEach((entry) => batch.delete(entry.ref));
      await batch.commit();
    }
    await this.loadForUser(uid);
  }

  async getCartDetails(userId: string): Promise<CartItemDetails[]> {
    const { store, uid } = this.requireUser(userId);
    const snapshot = await getDocs(collection(store, 'users', uid, 'cart'));
    const details = await Promise.all(snapshot.docs.map(async (entry) => {
      const item = this.toCartItem(entry.id, uid, entry.data());
      const medicineSnapshot = await getDoc(doc(store, 'medicines', item.medicineId));
      const medicine = medicineSnapshot.exists() ? medicineSnapshot.data() : null;
      return {
        ...item,
        medicine: medicine ? {
          id: medicineSnapshot.id,
          medicineName: this.stringField(medicine['name']) || item.medicineId,
          price: this.numberField(medicine['sellingPrice']),
          brandName: this.stringField(medicine['brandName']) || undefined,
          category: this.stringField(medicine['category']) || undefined,
          description: this.stringField(medicine['description']) || undefined
        } : null
      };
    }));
    if (this.firebase.auth()?.currentUser?.uid === uid) {
      this._items.set(details.map(({ medicine, ...item }) => item));
      this.itemsUserId = uid;
    }
    return details;
  }

  private async requireActiveMedicine(store: NonNullable<ReturnType<FirebaseService['firestore']>>, medicineId: string): Promise<void> {
    const medicine = await getDoc(doc(store, 'medicines', medicineId));
    if (!medicine.exists() || !isStorefrontMedicineSellable(medicine.data())) throw new Error('This medicine is no longer available.');
  }

  private toCartItem(id: string, userId: string, data: Record<string, unknown>): CartItem {
    const medicineId = data['medicineId'];
    const quantity = data['quantity'];
    if (data['userId'] !== userId || medicineId !== id || !Number.isInteger(quantity)
      || (quantity as number) < 1 || (quantity as number) > 99) {
      throw new Error('A cart item contains invalid data.');
    }
    return { id, userId, medicineId, quantity: quantity as number };
  }

  private requireUser(userId: string) {
    this.firebase.requireConfigured();
    const auth = this.firebase.auth();
    const store = this.firebase.firestore();
    if (!auth?.currentUser || !store) {
      this._items.set([]);
      this.itemsUserId = null;
      throw new Error('Please sign in to use your cart.');
    }
    if (!userId || userId !== auth.currentUser.uid) {
      this._items.set([]);
      this.itemsUserId = auth.currentUser.uid;
      throw new Error('You can only access your own cart.');
    }
    return { store, uid: auth.currentUser.uid };
  }

  private validateId(id: string, label: string): void {
    if (typeof id !== 'string' || !id.trim() || id.includes('/')) throw new Error(`${label} ID is invalid.`);
  }

  private validateQuantity(quantity: number): void {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new Error('Quantity must be a whole number between 1 and 99.');
  }

  private stringField(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  private numberField(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }
}
