# KaziSphere Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: No path outside explicitly matched collections is accessible.
2. **PII Isolation**: User accounts (`users/{uid}`) contain `email` and `phone`. Only the owner (`uid == request.auth.uid`) or a verified Admin (`isAdmin()`) may read or list them.
3. **Admin Verification**: Admin privileges are checked via `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` OR verified runtime bootstrap email (`request.auth.token.email == 'mudigoomondi@gmail.com' && request.auth.token.email_verified == true`). Unverified email tokens are strictly rejected.
4. **Strict Revenue Isolation**: `revenue_transactions` and `supply_records` are strictly admin-only for reads, listings, updates, and deletes. Authenticated users may only append (`create`) validly shaped revenue entries matching their own `sourceUserId == request.auth.uid`.
5. **Approved Provider Visibility**: On `funding_providers`, all authenticated users may `get` and `list` documents where `status == 'APPROVED'`. Pending, rejected, or inactive providers are strictly restricted to the provider owner (`userId == request.auth.uid`) and Admin.
6. **Immutability & Negative-Balance Prevention**: Financial ledger records (`explorer_records`, `credit_transactions`, `wallet_transactions`, `idempotency_keys`) are append-only (`update`/`delete` denied). Monetary values must be `>= 0`.
7. **ID Poisoning & String Size Caps**: Every document path ID used in single-document reads/writes validates `^[a-zA-Z0-9_\\-]+$` and `<= 128` chars. Every string field checks `.size()`.
8. **Supply Cap**: `platform_state/global.currentSupply` must never exceed `1000000000000` (KSH 1 trillion) and must never be negative.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Admin Spoof**: `GET /revenue_transactions` with `{ email: "mudigoomondi@gmail.com", email_verified: false }` → `PERMISSION_DENIED`.
2. **Non-Admin Revenue Read**: `LIST /revenue_transactions` as regular user → `PERMISSION_DENIED`.
3. **Self-Assigned Provider Approval**: `CREATE /funding_providers/p1` by regular user with `{ status: "APPROVED" }` → `PERMISSION_DENIED`.
4. **Pending Provider Scraping**: `LIST /funding_providers` without filtering `status == 'APPROVED'` by regular user → `PERMISSION_DENIED`.
5. **PII Leak Read**: `GET /users/otherUid` by regular user → `PERMISSION_DENIED`.
6. **Email Directory Scraping**: `LIST /email_directory` by regular user → `PERMISSION_DENIED`.
7. **Shadow Field Injection**: `CREATE /jobs/j1` including `{ isAdminApproved: true }` → `PERMISSION_DENIED`.
8. **Negative KSH Balance**: `UPDATE /users/self` setting `{ kshBalance: -500 }` → `PERMISSION_DENIED`.
9. **ID Poisoning Attack**: `CREATE /jobs/` with a 500-char ID or invalid characters `../admin` → `PERMISSION_DENIED`.
10. **Supply Cap Overflow**: `UPDATE /platform_state/global` with `currentSupply: 2000000000000` → `PERMISSION_DENIED`.
11. **Ledger Record Tampering**: `UPDATE /explorer_records/rec1` or `DELETE /wallet_transactions/tx1` → `PERMISSION_DENIED`.
12. **Self-Message Participant Forgery**: `CREATE /messages/m1` where `senderId != request.auth.uid` → `PERMISSION_DENIED`.
