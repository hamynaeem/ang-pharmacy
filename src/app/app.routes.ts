import { Routes } from '@angular/router';
import { inject, Injector } from '@angular/core';

const staffRoles = ['admin', 'pharmacist', 'cashier', 'inventoryManager'];
const adminDashboard = () => import('./components/admin-dashboard/admin-dashboard.component')
  .then((module) => module.AdminDashboardComponent);
const firebaseAuthGuard = (route: import('@angular/router').ActivatedRouteSnapshot) => {
  const injector = inject(Injector);
  return import('./guards/auth.guard')
    .then(({ AuthGuard }) => injector.get(AuthGuard).canActivate(route));
};
const restoreFirebaseSession = () => {
  const injector = inject(Injector);
  return import('./services/auth.service')
    .then(({ AuthService }) => injector.get(AuthService).waitUntilReady())
    .then(() => true);
};

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'admin' },
  { path: 'store', loadComponent: () => import('./components/customer-dashboard/customer-dashboard.component').then((module) => module.CustomerDashboardComponent), canActivate: [restoreFirebaseSession] },
  { path: 'browse', loadComponent: () => import('./components/browse/browse.component').then((module) => module.BrowseComponent), canActivate: [restoreFirebaseSession] },
  { path: 'medicine/:id', loadComponent: () => import('./components/medicine-detail/medicine-detail.component').then((module) => module.MedicineDetailComponent), canActivate: [restoreFirebaseSession] },
  { path: 'cart', loadComponent: () => import('./components/cart/cart.component').then((module) => module.CartComponent), canActivate: [restoreFirebaseSession] },
  { path: 'wishlist', loadComponent: () => import('./components/wishlist/wishlist.component').then((module) => module.WishlistComponent), canActivate: [restoreFirebaseSession] },
  { path: 'upload-prescription', loadComponent: () => import('./components/upload-prescription/upload-prescription.component').then((module) => module.UploadPrescriptionComponent), canActivate: [restoreFirebaseSession] },
  { path: 'checkout', loadComponent: () => import('./components/checkout/checkout.component').then((module) => module.CheckoutComponent), canActivate: [firebaseAuthGuard] },
  { path: 'orders', loadComponent: () => import('./components/orders/orders.component').then((module) => module.OrdersComponent), canActivate: [firebaseAuthGuard] },
  { path: 'orders/:id', loadComponent: () => import('./components/order-detail/order-detail.component').then((module) => module.OrderDetailComponent), canActivate: [firebaseAuthGuard] },
  { path: 'login', loadComponent: () => import('./components/login/login.component').then((module) => module.LoginComponent) },
  { path: 'register', loadComponent: () => import('./components/register/register.component').then((module) => module.RegisterComponent) },
  {
    path: 'admin',
    canActivate: [firebaseAuthGuard],
    data: { roles: staffRoles },
    children: [
      { path: '', pathMatch: 'full', loadComponent: adminDashboard },
      { path: ':section', loadComponent: adminDashboard }
    ]
  },
  { path: '**', redirectTo: 'admin' }
];
