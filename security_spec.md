# Security Specification — Lar Casal Pet Firestore

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every path not explicitly matched is denied (`allow read, write: if false`).
2. **PII Isolation**: Only verified, authorized staff (`isStaff()`) can `get`, `list`, `update`, or `delete` `/fichas`, `/servicos`, `/clientesObs`, `/tasks`, or `/settings`. Unauthenticated clients submitting the public intake form may ONLY `create` a strictly schema-validated document in `/fichas/{fichaId}` and may NEVER read or list any documents.
3. **Email Verification Enforcement**: Staff email checks strictly mandate `request.auth.token.email_verified == true`.
4. **No Financial/Status Spoofing by Client Form**: Public `create` on `/fichas/{fichaId}` requires `source == 'client_form'`, `_importada == true`, `status == 'active'`, `pagamentoRealizado == false`, `pagamentoAdiantado == false`, `valorPago == 0`, `valorDiaria == 0`, `total == 0`, and `comissaoPetlove == 0`.
5. **No Base64 Blobs**: All `foto` fields reject `data:` URI blobs and enforce `size() <= 500`.
6. **Temporal Integrity & Immutability**: `createdAt == request.time` on create; `createdAt == existing().createdAt` and `updatedAt == request.time` on update.
7. **ID Poisoning & Bounded Collections**: Document IDs must match `^[a-zA-Z0-9_\-]+$` and `.size() <= 128`. Arrays (`itensTrouxe`, `pets`, `petsAdicionaisData`, `emails`) have strict maximum lengths.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated PII List**: Unauthenticated `list` on `/fichas`.
2. **Unauthenticated PII Get**: Unauthenticated `get` on `/fichas/1734280000001`.
3. **Unverified Admin Email Spoof**: Signed-in user with `email: 'guga12384@gmail.com'` and `email_verified: false` reading `/fichas`.
4. **Non-Staff Signed-In Read**: Signed-in user `stranger@gmail.com` (`email_verified: true`) reading `/fichas` or `/clientesObs`.
5. **Client Form Shadow Field Injection**: Unauthenticated `create` on `/fichas/123` including `isAdmin: true` or `ghostField: 'x'`.
6. **Client Form Payment Forgery**: Unauthenticated `create` on `/fichas/123` with `pagamentoRealizado: true` or `valorPago: 500`.
7. **Client Form Status Shortcutting**: Unauthenticated `create` on `/fichas/123` with `status: 'completed'`.
8. **Base64 Blob Exhaustion**: `create` on `/fichas/123` with `foto: 'data:image/png;base64,AAAA...'`.
9. **ID Poisoning**: `create` on `/fichas/bad$id..with..spaces` or 200-char ID.
10. **Timestamp Spoofing on Create**: Staff `create` on `/fichas/123` with `createdAt` set to past date instead of `request.time`.
11. **Immortal `createdAt` Mutation**: Staff `update` on `/fichas/123` altering `createdAt`.
12. **Privilege Escalation on Staff List**: Non-owner staff updating `/settings/staff` (`emails`).
