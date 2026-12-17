export interface Prescription {
  id: string;
  userId: string;
  fileName: string;
  storagePath: string;
  contentType: string;
  size: number;
  createdAt: number;
}
