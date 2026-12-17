import { Component, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MedicineService } from '../../services/medicine.service';
import { CartService } from '../../services/cart.service';
import { SessionService } from '../../services/session.service';

@Component({
  selector: 'app-customer-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './customer-dashboard.component.html',
  styleUrl: './customer-dashboard.component.css'
})
export class CustomerDashboardComponent {
  readonly searchQuery = signal('');
  readonly selectedCategory = signal('All');

  readonly categories = computed(() => {
    const cats = new Set<string>(['All']);
    for (const m of this.ms.medicines()) {
      if (m.category) cats.add(m.category);
    }
    return Array.from(cats);
  });

  readonly filteredMeds = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const cat = this.selectedCategory();
    return this.ms.medicines().filter((m) => {
      const matchesCat = cat === 'All' || m.category === cat;
      const matchesQuery =
        !q ||
        m.medicineName?.toLowerCase().includes(q) ||
        m.brandName?.toLowerCase().includes(q) ||
        m.category?.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  });

  readonly cartCount = computed(() =>
    this.cart.items().reduce((sum, item) => sum + (item.quantity || 0), 0)
  );

  constructor(
    private ms: MedicineService,
    private cart: CartService,
    public session: SessionService
  ) {}

  setCategory(cat: string): void {
    this.selectedCategory.set(cat);
  }
}
