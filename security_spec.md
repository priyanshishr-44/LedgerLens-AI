# LEDGERLENS Security Specification

## 1. Data Invariants
1. Every document lives strictly under `/users/{userId}` and is owned exclusively by `userId`.
2. No authenticated user can read, list, create, update, or delete another user's profile, invoices, bank transactions, reconciliations, or notifications.
3. All write operations require `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
4. `ownerId` and `createdAt` are immutable once written. `createdAt == request.time` on create; `updatedAt == request.time` on update.
5. Every string field has explicit `.size()` bounds; every array field (`invoiceIds`, `transactionIds`, `reasons`) has explicit size bounds (`<= 50`) and first-element type verification when non-empty.
6. Document IDs on single-document operations (`get`, `create`, `update`, `delete`) must match `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
7. Create requests use strict `hasAll` + `hasOnly` key checks; update requests use `affectedKeys().hasOnly(...)` combined with the full `isValid*()` helper.
8. Financial totals, tax amounts, and confidence scores are validated as bounded numbers (`confidence >= 0 && confidence <= 100`, non-negative amounts).

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Cross-tenant read**: User B attempts `get /users/userA/invoices/inv-1` -> DENIED.
2. **Cross-tenant list**: User B attempts `list /users/userA/transactions` -> DENIED.
3. **Unverified email write**: User with `email_verified: false` attempts `create /users/userA/invoices/inv-1` -> DENIED.
4. **Owner spoofing**: User A sends `ownerId: "userB"` inside `/users/userA/invoices/inv-1` -> DENIED.
5. **Shadow field injection**: User A includes `isAdmin: true` in `UserProfile` create/update -> DENIED.
6. **ID poisoning**: User A writes `/users/userA/invoices/` + 200-char string with spaces -> DENIED.
7. **Timestamp forgery**: User A sends client ISO string for `createdAt` instead of `serverTimestamp()` -> DENIED.
8. **Immutable field tampering**: User A modifies `ownerId` or `createdAt` on an existing invoice -> DENIED.
9. **Value poisoning**: User A updates `totalAmount` to `"1000"` (string) or `-500` (negative) -> DENIED.
10. **Array overflow**: User A submits `reasons` array with 100 elements in `ReconciliationRecord` -> DENIED.
11. **Status injection**: User A sets invoice `status` to `"Hacked"` (not in enum) -> DENIED.
12. **Ghost update on profile**: User A updates `email` with 500-char string -> DENIED.
