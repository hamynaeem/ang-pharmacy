# MediFlow Pharmacy Operations

Angular 22 pharmacy management frontend with Firebase Authentication, Cloud Firestore, Cloud Storage, callable Cloud Functions, and Firebase Hosting. The Angular app is a client; sensitive stock, billing, and return writes run in authenticated Cloud Functions using Firestore transactions.

## What is implemented

- Firebase email/password sign-in, customer registration, password reset, profile updates, and reauthenticated password changes.
- Staff roles: `admin`, `pharmacist`, `cashier`, and `inventoryManager`. Staff routes and user-management actions are role restricted.
- Firestore-backed dashboard, medicine/category/customer/supplier/expense management, sales and purchase history, batch inventory and expiry views, settings, and staff account administration.
- POS sales through the `createSale` callable: server-priced, batch-aware FEFO stock allocation, expiry checks, discount/tax calculation, profit calculation, and atomic sale/stock-movement writes.
- Purchase receiving through `receivePurchase`: duplicate-invoice protection, batch creation/update, supplier validation, and atomic purchase/stock-movement writes.
- Sales returns through a pending inspection state. Only authorized staff may inspect; sellable restocking is restricted to the original unexpired batch. Quarantine never restores sellable stock. Rejected returns do not issue refunds.
- Purchase returns through a transaction that validates original purchase quantities and current batch stock before stock-out; supplier credit is recorded as pending.
- Date-filtered daily, weekly, monthly, yearly sales, profit/loss, purchase, expense, payment, customer, supplier, inventory, expiry, low-stock, and return reports. Reports export as native `.xlsx` workbooks or CSV and can be printed/saved to PDF by the browser.
- Medicine image upload to Firebase Storage (JPEG, PNG, or WebP, up to 5 MB), with the resulting HTTPS image URL and Storage path saved on the medicine record.
- Customer cart and wishlist documents in owner-scoped Firestore subcollections, plus immutable pending online order requests with catalogue price snapshots. Online requests do not reserve inventory or create completed sales.
- Manual stock adjustments through `adjustStock`, with reason tracking and a transaction-enforced non-negative quantity.
- Administrator-only staff account creation, password setup emails, role changes, account disabling, and protection against disabling the final active administrator.
- Security rules deny client writes to batches, sales, purchases, sale items, purchase items, stock movements, and return records. Customer cart/wishlist/order access is restricted to the authenticated owner. Firebase Admin credentials never ship to the browser.
- Firebase Storage-backed private prescription uploads, plus a responsive operations console with search, pagination, confirmation before deletion, live list updates, light/dark theme toggle, and printable sale receipts.

The storefront still uses Dexie for its medicine browse catalogue; customer carts, wishlists, and pending order requests are stored in Firestore. Online orders are requests only and need staff confirmation; they do not reserve stock or become completed sales. Reports export to `.xlsx`/CSV or browser print-to-PDF; barcode-camera scanning is not included. Refund disbursement and supplier-credit settlement are recorded as pending operational obligations and are not sent to payment providers. Configure and test the project-specific Firebase services and policies before production.

## Requirements

- Node.js 22.22.3+, 24.15+, or 26+ for Angular 22 tooling. Cloud Functions are deployed on Node.js 20.
- Firebase CLI: `npm install --global firebase-tools`
- A Java runtime is required to run the local Firebase Emulator Suite.
- A Firebase project with Authentication (Email/Password), Cloud Firestore, Cloud Functions, Cloud Storage, and Hosting enabled. Cloud Functions deployment may require the Blaze plan.

## Install and run Angular

```powershell
npm install
```

Edit [`public/firebase-config.js`](public/firebase-config.js) with the Firebase **web app** configuration from Firebase Console → Project settings → Your apps. These values identify the Firebase web project and are public; do not put service-account keys, Admin SDK credentials, or other secrets in this file. Restrict the API key to the required Firebase APIs and configure Firebase App Check before production.

```powershell
npm start
```

Open `http://localhost:4200`. Without Firebase configuration, the operations route redirects to sign-in and Firebase-backed operations remain unavailable.

## Firebase project setup and deployment

1. Authenticate and select the intended project:

   ```powershell
   firebase login
   firebase use --add
   ```

2. Enable Email/Password in Firebase Authentication. Create the first administrator in Authentication, then create `users/{authUid}` in Firestore with `id`, `name`, `email`, `role: "admin"`, `active: true`, and a numeric `createdAt`. Do this through the Firebase Console or a trusted administrative script; public registration can only create customer profiles.

3. Install and compile Cloud Functions:

   ```powershell
   npm --prefix functions install
   npm run functions:build
   ```

4. Build and deploy the app and Firebase configuration:

   ```powershell
   npm run build
   firebase deploy
   ```

   The deploy config publishes Firestore rules/indexes, Storage rules, Functions, and Angular Hosting. To deploy only policies and functions first, use `firebase deploy --only firestore:rules,firestore:indexes,storage,functions`.

Never deploy permissive test rules. Review Firebase Authentication authorized domains, API key restrictions, App Check, Cloud Functions region, billing alerts, and backup/retention policy before production use.

## Collections

| Collection | Purpose and key document fields |
|---|---|
| `users` | Firebase UID keyed profiles: name, email, phone, role, active, createdAt. Role changes are callable/admin-only. |
| `medicines` | Catalogue/master data: name, genericName, brandName, category, manufacturer, barcode, sellingPrice, rack, description, active. |
| `medicine_batches` | Separate inventory lots: medicineId, medicineName, batchNumber, quantity, purchasePrice, sellingPrice, manufacturingDate, expiryDate, minimumStock. Written only by trusted Functions. |
| `categories` | Medicine categories and descriptions. |
| `sales` | Callable-created invoice totals, tax, discount, costOfGoods, profit, customer/payment data, createdBy, createdAt. |
| `sale_items` | Sale line snapshots with medicine, quantity, actual batch-weighted price, and line total. |
| `purchases` | Callable-created supplier invoice and payment summary. |
| `purchase_items` | Purchase line and batch snapshots. |
| `customers` | Customer name, phone, email, address and account data. |
| `suppliers` | Supplier name, company, phone, email, address. |
| `expenses` | Operating expenses including amount, category, payment method and date. |
| `stock_movements` | Append-only purchase/sale stock deltas, batch, actor, and timestamp. |
| `supplier_invoice_keys` | Private server-only hashed keys preventing duplicate supplier invoice reception. |
| `returns` | Callable-created sale and purchase returns with item snapshots, reason, amounts, status, inspection decision, actor, and timestamps. |
| `settings` | Store configuration. `settings/pharmacy` is read by transaction functions for taxRate and used for pharmacy details. |
| `users/{uid}/cart` | Customer-owned medicine ID, quantity, and owner fields; quantity is constrained to 1–99. |
| `users/{uid}/wishlist` | Customer-owned medicine ID and owner fields. |
| `users/{uid}/orders` | Immutable customer-submitted order request with price snapshots, `status: "pending"`, and creation time. No stock is reserved. |
| `users/{uid}/saleRequests` | Private server-only idempotency records for POS sale retries. |
| `users/{uid}/returnRequests` | Private server-only idempotency records for customer/staff return retries. |

Firestore timestamps are used for business event times; current profile creation timestamps are numeric milliseconds. Batch identity is represented by a separate document, not a single medicine expiry field.

## Security and transaction notes

- Firestore and Storage rules are in [`firestore.rules`](firestore.rules) and [`storage.rules`](storage.rules). Staff membership is read from `users/{uid}` and data access is role-limited.
- `createSale` rejects invalid payment data, inactive medicines, expired/insufficient batches, and excessive discounts. It chooses the earliest-expiring eligible batches, calculates money to two decimal places, and atomically writes the sale, sale items, batch quantity changes, stock movements, and an idempotency record.
- `receivePurchase` validates supplier, invoice, batch dates and quantity, blocks a duplicate supplier invoice, and atomically creates the purchase, batch records, line items and stock movements.
- `createSalesReturn` calculates a provisional refund from the original sale lines and batch allocation; `inspectSalesReturn` records the inspection decision and only restores stock for eligible unexpired original batches. `createPurchaseReturn` prevents returning more than the original received quantity or available batch stock.
- POS sales and returns use request IDs to prevent duplicate writes on safe retries.
- `medicine_batches`, sales, purchases, and returns are read by staff; financial and inventory changes remain server-only.
- `createStaffAccount` and `setStaffAccount` are administrator-only and enforce that an active administrator remains.
- Firestore indexes are declared in [`firestore.indexes.json`](firestore.indexes.json). Add indexes when deploying any future compound queries.
- Functions use the Firebase Admin SDK only on the server. No service-account credentials belong in `src/` or `public/`.

## Validation

```powershell
npm run build
npm --prefix functions run build
npm test -- --watch=false
npm audit
npm --prefix functions audit
```

At the current dependency versions, both npm audits report zero known vulnerabilities. Firebase CLI commands are available through `npx firebase-tools`, but emulator rules tests could not run in the current environment because Java is unavailable. No deployment or live Firebase workflow test was attempted because the project-specific web configuration and Firebase project ID have not been supplied.
