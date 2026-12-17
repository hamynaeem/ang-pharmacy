import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { SessionService } from '../../services/session.service';
import { OrderService } from '../../services/order.service';

@Component({
  selector: 'app-order-detail',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './order-detail.component.html',
  styleUrl: './order-detail.component.css'
})
export class OrderDetailComponent {
  order: any = null;
  items: Array<{ name: string; price: number; quantity: number }> = [];
  loading = true;
  error = '';

  constructor(private route: ActivatedRoute, private session: SessionService, private orderService: OrderService) {}

  async ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    const user = this.session.currentUser();
    if (!user) {
      this.error = 'Please sign in to view this order.';
      this.loading = false;
      return;
    }
    if (!id) {
      this.error = 'Order not found.';
      this.loading = false;
      return;
    }
    await this.load(user.id, id);
  }

  async load(userId: string, id: string) {
    try {
      this.order = await this.orderService.getOrderForUser(userId, id);
      if (!this.order) {
        this.error = 'Order not found.';
        return;
      }
      this.items = this.order.medicines.map((item: any) => ({
        name: typeof item.medicineName === 'string' ? item.medicineName : item.medicineId,
        price: item.price,
        quantity: item.quantity
      }));
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unable to load this order.';
    } finally {
      this.loading = false;
    }
  }

  printInvoice() {
    if (!this.order) return;
    const w = window.open('', '_blank');
    if (!w) return;
    const html = `
      <html>
      <head><title>Invoice ${this.order.id}</title></head>
      <body>
        <h1>Invoice</h1>
        <div>Order: ${this.order.id}</div>
        <div>Date: ${new Date(this.order.createdAt).toLocaleString()}</div>
        <table border="1" cellpadding="6" cellspacing="0" style="width:100%;border-collapse:collapse;margin-top:10px;">
          <thead><tr><th>Item</th><th>Qty</th><th>Price</th></tr></thead>
          <tbody>
            ${this.items.map(it => `<tr><td>${this.escapeHtml(it.name)}</td><td>${it.quantity}</td><td>₹${it.price}</td></tr>`).join('')}
          </tbody>
        </table>
        <div style="margin-top:10px;font-weight:bold;">Total: ₹${this.order.totalAmount}</div>
      </body>
      </html>
    `;
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.print();
  }

  private escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character] as string);
  }
}

