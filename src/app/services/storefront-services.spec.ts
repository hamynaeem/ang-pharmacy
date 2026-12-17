import { signal } from '@angular/core';
import { CartService } from './cart.service';
import { FirebaseService } from './firebase.service';
import { OrderService } from './order.service';
import { WishlistService } from './wishlist.service';
import { isStorefrontMedicineSellable } from './storefront-catalogue';

function firebaseFor(uid = 'customer-1'): FirebaseService {
  return {
    requireConfigured: () => undefined,
    auth: () => ({ currentUser: { uid } }),
    firestore: () => ({})
  } as unknown as FirebaseService;
}

describe('storefront data services', () => {
  it('treats missing active fields as sellable but blocks explicitly inactive medicines', () => {
    expect(isStorefrontMedicineSellable({})).toBe(true);
    expect(isStorefrontMedicineSellable({ active: true })).toBe(true);
    expect(isStorefrontMedicineSellable({ active: false })).toBe(false);
    expect(isStorefrontMedicineSellable(undefined)).toBe(false);
  });

  it('rejects cart access when the requested owner is not signed in', async () => {
    const service = new CartService(firebaseFor(), { currentUser: signal({ id: 'customer-1' }) } as any);

    await expect(service.loadForUser('another-user')).rejects.toThrow('You can only access your own cart.');
  });

  it('rejects invalid cart quantities before writing', async () => {
    const service = new CartService(firebaseFor(), { currentUser: signal({ id: 'customer-1' }) } as any);

    await expect(service.addToCart('customer-1', 'medicine-1', 0)).rejects.toThrow('Quantity must be a whole number');
  });

  it('rejects empty order requests before reading the catalogue', async () => {
    const service = new OrderService(firebaseFor());

    await expect(service.placeOrder('customer-1', [])).rejects.toThrow('An order must contain between 1 and 50 medicines.');
  });

  it('rejects invalid wishlist document IDs before writing', async () => {
    const service = new WishlistService(firebaseFor());

    await expect(service.add('customer-1', 'invalid/id')).rejects.toThrow('Medicine ID is invalid.');
  });
});
