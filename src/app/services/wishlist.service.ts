import { Injectable } from '@angular/core';
import { collection, deleteDoc, doc, getDoc, getDocs, runTransaction, setDoc } from 'firebase/firestore';
import type { WishlistItem } from '../models/wishlist.model';
import { FirebaseService } from './firebase.service';
import { isStorefrontMedicineSellable } from './storefront-catalogue';

export interface WishlistItemDetails extends WishlistItem {
  medicineName: string;
}

@Injectable({ providedIn: 'root' })
export class WishlistService {
  constructor(private firebase: FirebaseService) {}

  async getForUser(userId: string): Promise<WishlistItem[]> {
    const { store, uid } = this.requireUser(userId);
    const snapshot = await getDocs(collection(store, 'users', uid, 'wishlist'));
    return snapshot.docs.map((entry) => this.toWishlistItem(entry.id, uid, entry.data()));
  }

  async getDetailsForUser(userId: string): Promise<WishlistItemDetails[]> {
    const { store, uid } = this.requireUser(userId);
    const snapshot = await getDocs(collection(store, 'users', uid, 'wishlist'));
    return Promise.all(snapshot.docs.map(async (entry) => {
      const item = this.toWishlistItem(entry.id, uid, entry.data());
      const medicine = await getDoc(doc(store, 'medicines', item.medicineId));
      return {
        ...item,
        medicineName: medicine.exists() && typeof medicine.get('name') === 'string'
          ? medicine.get('name') as string
          : item.medicineId
      };
    }));
  }

  async add(userId: string, medicineId: string): Promise<WishlistItem> {
    const { store, uid } = this.requireUser(userId);
    this.validateId(medicineId, 'Medicine');
    await this.requireActiveMedicine(store, medicineId);
    const item: WishlistItem = { id: medicineId, userId: uid, medicineId };
    await setDoc(doc(store, 'users', uid, 'wishlist', medicineId), item);
    return item;
  }

  async remove(id: string, userId: string): Promise<void> {
    const { store, uid } = this.requireUser(userId);
    this.validateId(id, 'Wishlist item');
    await deleteDoc(doc(store, 'users', uid, 'wishlist', id));
  }

  async toggle(userId: string, medicineId: string): Promise<WishlistItem | null> {
    const { store, uid } = this.requireUser(userId);
    this.validateId(medicineId, 'Medicine');
    const itemRef = doc(store, 'users', uid, 'wishlist', medicineId);
    const item: WishlistItem = { id: medicineId, userId: uid, medicineId };
    return runTransaction(store, async (transaction) => {
      const existing = await transaction.get(itemRef);
      if (existing.exists()) {
        transaction.delete(itemRef);
        return null;
      }
      const medicineRef = doc(store, 'medicines', medicineId);
      const medicine = await transaction.get(medicineRef);
      if (!medicine.exists() || !isStorefrontMedicineSellable(medicine.data())) throw new Error('This medicine is no longer available.');
      transaction.set(itemRef, item);
      return item;
    });
  }

  private async requireActiveMedicine(store: NonNullable<ReturnType<FirebaseService['firestore']>>, medicineId: string): Promise<void> {
    const medicine = await getDoc(doc(store, 'medicines', medicineId));
    if (!medicine.exists() || !isStorefrontMedicineSellable(medicine.data())) throw new Error('This medicine is no longer available.');
  }

  private toWishlistItem(id: string, userId: string, data: Record<string, unknown>): WishlistItem {
    if (data['userId'] !== userId || data['medicineId'] !== id || typeof data['medicineId'] !== 'string' || !data['medicineId'].trim()) {
      throw new Error('A wishlist item contains invalid data.');
    }
    return { id, userId, medicineId: data['medicineId'] };
  }

  private requireUser(userId: string) {
    this.firebase.requireConfigured();
    const auth = this.firebase.auth();
    const store = this.firebase.firestore();
    if (!auth?.currentUser || !store) throw new Error('Please sign in to access your wishlist.');
    if (!userId || userId !== auth.currentUser.uid) throw new Error('You can only access your own wishlist.');
    return { store, uid: auth.currentUser.uid };
  }

  private validateId(id: string, label: string): void {
    if (typeof id !== 'string' || !id.trim() || id.includes('/')) throw new Error(`${label} ID is invalid.`);
  }
}
