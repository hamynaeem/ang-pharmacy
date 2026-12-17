import Dexie from 'dexie';
import { User } from '../models/user.model';
import { Medicine } from '../models/medicine.model';
import { Order } from '../models/order.model';
import { CartItem } from '../models/cart.model';
import { WishlistItem } from '../models/wishlist.model';
import { Prescription } from '../models/prescription.model';

export class PharmacyDB extends Dexie {
  users!: Dexie.Table<User, string>;
  medicines!: Dexie.Table<Medicine, string>;
  orders!: Dexie.Table<Order, string>;
  cart!: Dexie.Table<CartItem, string>;
  wishlist!: Dexie.Table<WishlistItem, string>;
  prescriptions!: Dexie.Table<Prescription, string>;

  constructor() {
    super('pharmacy-db');
    this.version(1).stores({
      users: 'id, email, name, phone, createdAt',
      medicines: 'id, medicineName, category, manufacturer, stock, expiryDate, barcode',
      orders: 'id, userId, status, createdAt',
      cart: 'id, userId, medicineId',
      wishlist: 'id, userId, medicineId',
      prescriptions: 'id, userId, fileName, createdAt'
    });

    this.users = this.table('users');
    this.medicines = this.table('medicines');
    this.orders = this.table('orders');
    this.cart = this.table('cart');
    this.wishlist = this.table('wishlist');
    this.prescriptions = this.table('prescriptions');
  }
}

export const db = new PharmacyDB();
