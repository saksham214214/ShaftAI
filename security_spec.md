# Firestore Security Specification

## 1. Data Invariants
1. **Owner-Only Profile Isolation**: A document at `/users/{userId}` contains PII (`email`, `displayName`, `bio`) and may only be read, created, updated, or deleted when `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Master Gate Chat Ownership**: A chat session at `/users/{userId}/chats/{chatId}` must have `userId == request.auth.uid`, valid ID format (`^[a-zA-Z0-9_\\-]+$`), and immutable `userId` and `createdAt` (`request.time`).
3. **Subcollection Parent Sync**: A message at `/users/{userId}/chats/{chatId}/messages/{messageId}` can only exist if its parent `/users/{userId}/chats/{chatId}` exists (or is created in the same atomic batch via `existsAfter`) and belongs to `userId == request.auth.uid`.
4. **Strict Payload Boundaries**: Every string, array, and enum is size- and type-validated (`content <= 32000`, `artifactCode <= 64000`, `sources.size() <= 20`). No shadow/unrecognized keys are permitted.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Profile Read**: `auth = null` reading `/users/user_1` -> `PERMISSION_DENIED`.
2. **Cross-User Profile Read (PII Leak)**: `auth.uid = "user_2"` reading `/users/user_1` -> `PERMISSION_DENIED`.
3. **Unverified Email Write**: `auth.uid = "user_1"`, `email_verified = false` writing `/users/user_1` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Profile**: Creating `/users/user_1` with `{ uid: "user_1", ..., isAdmin: true }` -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Chat Create**: `auth.uid = "user_2"` creating `/users/user_2/chats/c1` with `{ userId: "user_1", ... }` -> `PERMISSION_DENIED`.
6. **Client Timestamp Forgery**: Creating `/users/user_1/chats/c1` with `createdAt = pastDate` instead of `request.time` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Creating `/users/user_1/chats/invalid$id..` -> `PERMISSION_DENIED`.
8. **Immutable Field Mutation**: Updating `/users/user_1/chats/c1` to change `userId` or `createdAt` -> `PERMISSION_DENIED`.
9. **Update-Gap Shadow Key**: Updating `/users/user_1/chats/c1` with `{ title: "New", updatedAt: serverTimestamp, hacked: true }` -> `PERMISSION_DENIED`.
10. **Orphaned Message Write**: Creating `/users/user_1/chats/nonexistent/messages/m1` without parent chat existing -> `PERMISSION_DENIED`.
11. **Oversized Message Content**: Creating `/users/user_1/chats/c1/messages/m1` with `content.size() == 50000` -> `PERMISSION_DENIED`.
12. **Cross-User Chat List Scraping**: `auth.uid = "user_2"` listing `/users/user_1/chats` -> `PERMISSION_DENIED`.
