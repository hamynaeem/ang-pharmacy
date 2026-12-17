import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SessionService } from '../../services/session.service';
import { CartService } from '../../services/cart.service';

@Component({
  selector: 'app-cart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './cart.component.html',
  styleUrl: './cart.component.css'
})
export class CartComponent implements OnInit {
  items: any[] = [];
  error = '';
  constructor(private session: SessionService, private cart: CartService) {}
  async ngOnInit() {
    const user = this.session.currentUser();
    if (!user) return;
    try {
      this.items = await this.cart.getCartDetails(user.id);
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unable to load your cart.';
    }
  }
}

