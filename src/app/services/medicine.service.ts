import { Injectable, signal } from '@angular/core';
import { db } from '../db/pharmacy-db';
import type { Medicine } from '../models/medicine.model';

@Injectable({ providedIn: 'root' })
export class MedicineService {
  medicines = signal<Medicine[]>([]);

  constructor() {
    this.loadAll();
  }

  async loadAll() {
    const all = await db.medicines.toArray();
    this.medicines.set(all || []);
  }

  async addMedicine(m: Medicine) {
    if (!m.id) m.id = crypto.randomUUID();
    await db.medicines.put(m);
    await this.loadAll();
  }

  async updateMedicine(m: Medicine) {
    await db.medicines.put(m);
    await this.loadAll();
  }

  async deleteMedicine(id: string) {
    await db.medicines.delete(id);
    await this.loadAll();
  }

  async search(query: string) {
    const q = query.toLowerCase();
    const res = await db.medicines.filter((m: Medicine) => {
      return (
        m.medicineName.toLowerCase().includes(q) ||
        (m.brandName || '').toLowerCase().includes(q) ||
        (m.genericName || '').toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q)
      );
    }).toArray();
    return res;
  }
}
