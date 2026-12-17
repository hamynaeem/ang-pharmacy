export interface OrderItem {
  medicineId: string;
  medicineName?: string;
  quantity: number;
  price: number;
}

export interface Order {
  id: string;
  userId: string;
  medicines: OrderItem[];
  totalAmount: number;
  status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
  createdAt: number;
}
