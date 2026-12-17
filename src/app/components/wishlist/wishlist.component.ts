import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SessionService } from '../../services/session.service';
import { WishlistService } from '../../services/wishlist.service';

@Component({
  selector: 'app-wishlist',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './wishlist.component.html',
  styleUrl: './wishlist.component.css'
})
export class WishlistComponent implements OnInit {
  items: any[] = [];
  error = '';
  constructor(private session: SessionService, private wishlist: WishlistService) {}
  async ngOnInit() {
    const user = this.session.currentUser();
    if (!user) return;
    try {
      this.items = await this.wishlist.getDetailsForUser(user.id);
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unable to load your wishlist.';
    }
  }
}

