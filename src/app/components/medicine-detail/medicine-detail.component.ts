import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { doc, getDoc } from 'firebase/firestore';
import { CartService } from '../../services/cart.service';
import { SessionService } from '../../services/session.service';
import { FirebaseService } from '../../services/firebase.service';
import { isStorefrontMedicineSellable } from '../../services/storefront-catalogue';

@Component({
  selector: 'app-medicine-detail',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './medicine-detail.component.html',
  styleUrl: './medicine-detail.component.css'
})
export class MedicineDetailComponent {
  medicine: any = null;
  error = '';

  constructor(
    private route: ActivatedRoute,
    private cart: CartService,
    private session: SessionService,
    private firebase: FirebaseService
  ) {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) void this.loadMedicine(id);
    else this.error = 'Medicine not found.';
  }

  async loadMedicine(id: string) {
    try {
      this.firebase.requireConfigured();
      const store = this.firebase.firestore();
      if (!store) throw new Error('Cloud Firestore is unavailable.');
      const snapshot = await getDoc(doc(store, 'medicines', id));
      if (!snapshot.exists() || !isStorefrontMedicineSellable(snapshot.data())) {
        this.error = 'Medicine not found or no longer available.';
        return;
      }
      const data = snapshot.data();
      this.medicine = {
        ...data,
        id: snapshot.id,
        medicineName: typeof data['name'] === 'string' ? data['name'] : '',
        price: typeof data['sellingPrice'] === 'number' ? data['sellingPrice'] : 0,
        brandName: typeof data['brandName'] === 'string' ? data['brandName'] : data['manufacturer']
      };
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unable to load this medicine.';
    }
  }

  async addToCart() {
    const user = this.session.currentUser();
    if (!user) return alert('Please log in');
    try {
      await this.cart.addToCart(user.id, this.medicine.id, 1);
      alert('Added to cart');
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unable to add this medicine to your cart.';
    }
  }
}

