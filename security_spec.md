# Stilldesk Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}`, `/users/{userId}/tasks/{taskId}`, and `/users/{userId}/sessions/{sessionId}` belongs strictly to `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true` for writes).
2. `ownerId` inside every document must equal `request.auth.uid` on create and remain immutable on update.
3. No PII (email, phone, physical address) is stored in Firestore documents; authentication identity stays inside Firebase Auth.
4. Subcollection records (`tasks`, `sessions`) require the parent `/users/{userId}` document to exist with matching `ownerId`.
5. `createdAt`, `completedAt`, and `updatedAt` timestamps must match server `request.time`.
6. Completed `sessions` are immutable history entries (`allow update: if false`).
7. All strings enforce strict `.size()` bounds; `webhookEvents` array enforces `.size() <= 10` and static allowlist membership.
8. All document IDs (`userId`, `taskId`, `sessionId`) enforce `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
9. Default deny catch-all rejects every unmatched path.

## 2. The "Dirty Dozen" Attack Payloads
1. **Cross-user profile read**: User B attempts `get /users/userA`. Expected: `PERMISSION_DENIED`.
2. **Owner spoofing on create**: User A creates `/users/userA/tasks/t1` with `{ ownerId: "userB", ... }`. Expected: `PERMISSION_DENIED`.
3. **Shadow field injection**: User A creates `/users/userA/tasks/t1` with extra field `isAdmin: true`. Expected: `PERMISSION_DENIED`.
4. **Unverified email write**: Unverified token attempts `create /users/userA`. Expected: `PERMISSION_DENIED`.
5. **Poisoned doc ID**: User A creates `/users/userA/tasks/${'a'.repeat(200)}`. Expected: `PERMISSION_DENIED`.
6. **Value poisoning (type)**: User A updates task with `completedPomodoros: "ten"`. Expected: `PERMISSION_DENIED`.
7. **Value poisoning (oversized string)**: User A updates `scratchpad` with 6000-character string. Expected: `PERMISSION_DENIED`.
8. **Immutable field tampering**: User A updates task changing `createdAt` or `ownerId`. Expected: `PERMISSION_DENIED`.
9. **Client timestamp forgery**: User A creates session with `completedAt: new Date(2020, 0, 1)`. Expected: `PERMISSION_DENIED`.
10. **Session history mutation**: User A attempts `update /users/userA/sessions/s1`. Expected: `PERMISSION_DENIED`.
11. **Unbounded/malicious webhook event array**: User A writes `webhookEvents: ["evil.event"]`. Expected: `PERMISSION_DENIED`.
12. **Blanket list query**: User B attempts `list /users/userA/tasks`. Expected: `PERMISSION_DENIED`.
