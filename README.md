# Go Service (v3)

A simple credit book and ordering app for small retail shops (milk, eggs, bakery, stationery, and similar).

- **Super admin** (`/admin`): create shops, list them, reset the owner PIN, link an owner Google email, disable a shop, change the admin password.
- **Owner** (`/owner`): sign in with mobile or Shop ID + PIN, **or** with Google (only shops whose linked Google email matches). Manage items, customers, live orders, payments and dues. When adding a customer, a 4-digit login code and personal link are shown, with Copy and Send on WhatsApp.
- **Customer** (`/s/<shopId>` or `/s/<shopId>/c/<customerId>`): mobile + 4-digit code, once; stays signed in. Menu, +/- to order, live order status, bill/balance, history, Pay via UPI.
- English / Malayalam. Installable PWA. PINs and codes are hashed. Login attempts are rate-limited.

## Data
Firestore project `go-1729-b9fc3`, database **`default`**. New data lives only in `v3_*` collections. The live `go*` collections used by goservice.online are never read or written.

All app data goes through server APIs (httpOnly session cookie). The Firebase Admin SDK talks to Firestore; clients do not. Google sign-in uses Firebase Auth on the client, then the ID token is verified on the server.

## Scripts
`npm run dev` · `npm run dev:emu` (needs `firebase emulators:start --only auth,firestore`) · `npm run typecheck` · `npm test` · `npm run lint` · `npm run build`

## Environment
See `.env.example`. On Vercel, set `SESSION_SECRET` and `FIREBASE_SERVICE_ACCOUNT` (JSON of a service account key for `go-1729-b9fc3`) for Production and Preview. Do not commit secrets.

## Firestore rules
`firestore.rules.backup` is a copy of the live rules as fetched. `firestore.rules` is that text plus an additive `v3_*` deny-all block (Admin SDK bypasses rules). Rules are not deployed automatically; apply them in Firebase console → Firestore → database `default` → Rules, after comparing with the backup. The existing catch-all already denies `v3_*` to clients.

## Firebase Auth
Add `go-service-vercel.vercel.app` (and later `goservice.online`) to Firebase Authentication → Settings → Authorized domains, or Google sign-in for owners will fail in the browser.
