export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: 'admin' | 'pharmacist' | 'cashier' | 'inventoryManager' | 'customer';
  createdAt: number;
  active?: boolean;
}
