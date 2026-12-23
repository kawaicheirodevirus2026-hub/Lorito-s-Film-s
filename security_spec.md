# Security Specification — Lorito's Film's

## 1. Data Invariants
1. Only verified administrators (`email_verified == true` and either `email == 'mestre77.2057@gmail.com'` or UID present in `/admins/{uid}`) may create, update, toggle, or delete `/catalog/{mediaId}` or `/catalog/{mediaId}/episodes/{episodeId}`.
2. Public catalog reads (`get`/`list`) only expose documents where `active == true`, unless the requester is an authenticated admin.
3. Episode documents require an existing parent `/catalog/{mediaId}` with `type == 'series'` (`exists()`/`get()` Master Gate).
4. User profiles (`/users/{uid}`), Watchlist (`/users/{uid}/watchlist/{mediaId}`), and Playback Progress (`/users/{uid}/progress/{progressId}`) are strictly isolated to `request.auth.uid == uid` (or admin for profile read only).
5. Users cannot self-assign roles (`role`, `isAdmin`) or modify `/admins/{uid}` directly.
6. All timestamps (`createdAt`, `updatedAt`, `addedAt`, `grantedAt`) must match `request.time`. `createdAt` and `createdBy` / `userId` / `mediaId` are immutable after creation.
7. Every string, array, numeric field, and document ID obeys strict type, range, regex, and max-length bounds synced with `firebase-blueprint.json`.

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated write to `/catalog/sintel`
2. Authenticated non-admin write to `/catalog/fake-movie`
3. Spoofed admin email (`mestre77.2057@gmail.com`) with `email_verified: false` attempting `/catalog` write
4. Shadow field injection (`isVerified: true` / `isAdmin: true`) during `/users/{uid}` create
5. Non-owner reading `/users/otherUid` (PII isolation)
6. Non-owner writing `/users/otherUid/progress/sintel`
7. Client forging `createdAt` timestamp not equal to `request.time`
8. Poisoned document ID (`../../evil` or 200-char string) in `/catalog/{mediaId}`
9. Value poisoning: updating `/catalog/sintel` with `streamUrl` > 1500 chars or `rating: 999`
10. Orphan episode creation referencing non-existent `/catalog/missing-series`
11. Unbounded genres array (9+ entries) on `/catalog/{mediaId}`
12. Query scraping inactive `/catalog` documents (`active == false`) as non-admin
