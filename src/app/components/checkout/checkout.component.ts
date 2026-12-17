import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { SessionService } from '../../services/session.service';
import { CartService } from '../../services/cart.service';
import { OrderService } from '../../services/order.service';

@Component({
  selector: 'app-checkout',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './checkout.component.html',
  styleUrl: './checkout.component.css'
})
export class CheckoutComponent {
  user: any = null;
  items: any[] = [];
  total = 0;
  error = '';

  constructor(private session: SessionService, private cart: CartService, private orderService: OrderService, private router: Router) {}

  async ngOnInit() {
    this.user = this.session.currentUser();
    if (!this.user) return;
    try {
      this.items = await this.cart.getCartDetails(this.user.id);
      this.total = this.items.reduce((sum, item) => sum + ((item.medicine?.price || 0) * item.quantity), 0);
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unable to load checkout details.';
    }
  }

  async placeOrder() {
    if (!this.user) return alert('Please sign in');
    this.error = '';
    const orderItems = this.items.map((item) => ({ medicineId: item.medicineId, quantity: item.quantity }));
    try {
      await this.orderService.placeOrder(this.user.id, orderItems);
      try {
        await this.cart.clearCartForUser(this.user.id);
      } catch (error) {
        alert(`Your order was submitted, but the cart could not be cleared: ${error instanceof Error ? error.message : 'unknown error'}`);
        this.router.navigate(['/orders']);
        return;
      }
      alert('Order placed');
      this.router.navigate(['/orders']);
    } catch (err: any) {
      this.error = err?.message || 'Order failed';
    }
  }
}

