export interface Medicine {
  id: string;
  medicineName: string;
  brandName?: string;
  genericName?: string;
  category?: string;
  manufacturer?: string;
  price: number;
  discount?: number;
  stock: number;
  expiryDate?: string;
  description?: string;
  sideEffects?: string;
  dosageInstructions?: string;
  prescriptionRequired?: boolean;
  barcode?: string;
  image?: string;
}
