# Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document ID in `users`, `admins`, and `cloudBackups` must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
2. Users cannot self-assign `Super Admin` or `Admin` roles on profile creation; non-admin user creation is locked to `Staff` role unless executed by an admin.
3. All `users` PII fields (`email`, `displayName`, `role`) are strictly readable only by the document owner (`request.auth.uid == userId`) or a verified admin.
4. `createdAt` and `updatedAt` must equal `request.time` on creation, and `createdAt` and `ownerId`/`uid` are immutable after creation.
5. `cloudBackups` writes require verified email authentication and strict owner/admin enforcement with no arbitrary shadow fields.
6. Every `allow list` query evaluates `resource.data` against `request.auth.uid` or `isAdmin()`, never delegating filtering solely to the client.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read on `/users/u1` -> `PERMISSION_DENIED`
2. Unverified email user writing `/cloudBackups/b1` -> `PERMISSION_DENIED`
3. Non-admin creating `/users/u2` with `role: "Super Admin"` -> `PERMISSION_DENIED`
4. Shadow field injection (`isAdmin: true`) in `/cloudBackups/b1` -> `PERMISSION_DENIED`
5. Identity spoofing (`ownerId: "victim-uid"`) on `/cloudBackups/b1` -> `PERMISSION_DENIED`
6. Oversized document ID (`"a".repeat(200)`) -> `PERMISSION_DENIED`
7. Oversized `businessName` (`"x".repeat(500)`) -> `PERMISSION_DENIED`
8. Client-spoofed `createdAt` timestamp not equal to `request.time` -> `PERMISSION_DENIED`
9. Mutating immutable `ownerId` during update -> `PERMISSION_DENIED`
10. Non-owner reading another user's `/users/otherUid` PII -> `PERMISSION_DENIED`
11. Unscoped `list` query on `/cloudBackups` by non-owner -> `PERMISSION_DENIED`
12. Non-admin attempting to write `/admins/attacker` -> `PERMISSION_DENIED`
