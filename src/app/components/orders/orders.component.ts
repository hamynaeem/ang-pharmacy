import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { SessionService } from '../../services/session.service';
import { OrderService } from '../../services/order.service';

@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './orders.component.html',
  styleUrl: './orders.component.css'
})
export class OrdersComponent {
  orders: any[] = [];
  error = '';
  constructor(private session: SessionService, private orderService: OrderService, private router: Router) {}
  async ngOnInit() {
    const user = this.session.currentUser();
    if (!user) return;
    try {
      this.orders = await this.orderService.getOrdersForUser(user.id);
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unable to load your orders.';
    }
  }

  view(id: string) {
    this.router.navigate(['/orders', id]);
  }
}

