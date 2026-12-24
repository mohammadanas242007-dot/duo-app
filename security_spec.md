# DUO Security Specification (Phase 0)

## 1. Data Invariants
1. Only **two** verified Google accounts may read or write any DUO collection:
   - Owner: `mohammadanas242007@gmail.com` (with `email_verified == true`).
   - Partner: exact verified email stored in `/duo_config/settings.partnerEmail` (when non-empty and `email_verified == true`).
2. Zero PII (emails) are exposed outside `/duo_config/settings`, which is strictly readable and writable by the Owner alone.
3. Every single document write passes a standalone `isValid[Entity]` schema validator enforcing required keys, allowed keys (`hasOnly`), types, string lengths, list/map bounds, immutable ownership fields, and `request.time` server timestamps.
4. No third user, anonymous user, or unverified email can read, list, create, update, or delete any document in DUO.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Third-user chat read**: Authenticated user `stranger@gmail.com` reads `/messages`.
2. **Third-user config hijack**: Authenticated user `stranger@gmail.com` updates `/duo_config/settings.partnerEmail`.
3. **Unverified owner spoof**: `email == "mohammadanas242007@gmail.com"` with `email_verified == false` writes `/duo_config/settings`.
4. **Shadow field on message**: Authorized user creates message with extra field `isAdmin: true`.
5. **Identity spoofing on message**: Authorized partner creates message with `senderId` equal to Owner's UID.
6. **Role escalation on profile**: Partner creates `/users/{uid}` with `role: "owner"`.
7. **Timestamp forgery**: Authorized user creates memory with client `createdAt` in 1999 instead of `request.time`.
8. **ID poisoning**: Authorized user creates memory with 200-character document ID containing invalid characters.
9. **Oversized message payload**: Authorized user submits message `text` exceeding 2,000 characters.
10. **PII read by partner**: Partner attempts `get` on `/duo_config/settings` to view raw emails.
11. **Message sender rewrite**: Authorized user updates message `senderId` or `text` instead of only `reactions`/`readBy`.
12. **Orphaned playlist track**: Authorized user adds track under non-existent `/music_playlists/missingId/tracks/t1`.
