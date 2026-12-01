# MUSEY — API Contracts (v1)

Platform-agnostic HTTP & Realtime contract shared across **Web**, **Android**, and **Windows** clients.

## 1. Transport & Headers

- Base path: `/api/v1`
- Content-Type: `application/json`
- Client identification headers (recommended on all native & web calls):
  - `X-Musey-Platform`: `web` | `android` | `windows`
  - `X-Musey-Client-Version`: semver string (e.g. `0.1.0`)
- Authentication (Stage 2+):
  - Web SSR/CSR: HTTP-only Supabase Auth cookies.
  - Android & Windows native clients: `Authorization: Bearer <supabase_access_token>`.

## 2. Standard Response Envelope

### Success
```json
{
  "ok": true,
  "data": {},
  "meta": {
    "cursor": null,
    "hasMore": false
  }
}
```

### Error
```json
{
  "ok": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable error description",
    "details": {}
  }
}
```

Error codes defined in `src/contracts/api.ts`:
`BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `VALIDATION_ERROR`, `RATE_LIMITED`, `NOT_IMPLEMENTED`, `INTERNAL_ERROR`.

## 3. Implemented Endpoints (Stages 1–3)

### `GET /api/v1/health`
Returns service readiness, active stage, Supabase public configuration presence, and capability flags.

### `GET /api/v1/roadmap`
Returns the ordered Stage 1–7 implementation statuses and summaries.

### `POST /api/v1/auth/register`
Registers a new user via Supabase Auth with email, memorable non-compromised password, display name, preferred locale (`en` | `ru`), and unique case-insensitive username. Enforces email verification before session activation.

### `POST /api/v1/auth/login`
Authenticates email + password via Supabase Auth. Sets SSR auth cookies for web clients; includes `accessToken` when `X-Musey-Platform` is `android` or `windows`. Rejects unverified accounts (`EMAIL_NOT_VERIFIED`).

### `POST /api/v1/auth/logout` · `POST /api/v1/auth/resend-verification` · `POST /api/v1/auth/forgot-password` · `POST /api/v1/auth/reset-password` · `GET /api/v1/auth/session`
Lifecycle session and recovery endpoints.

### `GET /api/v1/usernames/check?username=...`
Validates format and checks case-insensitive availability via `is_username_available` RPC. Never returns email addresses or user IDs.

### `GET /api/v1/profiles/me` · `PATCH /api/v1/profiles/me`
Reads or updates the caller's own `profiles` row (`username`, `displayName`, `bio`, `preferredLocale`, `discoverableByUsername`, `avatarVisibility`, `bioVisibility`) under `auth.uid() = id` RLS.

### `POST /api/v1/profiles/avatar` · `DELETE /api/v1/profiles/avatar`
Validates image magic bytes (JPEG/PNG/WebP, max 2 MB) and uploads/deletes the caller's avatar inside Supabase Storage `avatars/<uid>/...` under object ownership RLS.

### `GET /api/v1/users/search?q=...` · `GET /api/v1/users/:id`
Authenticated, rate-limited user lookup by case-insensitive `@username` substring and public profile lookup returning `{ id, username, displayName, avatarUrl, bio }` (never email).

### `GET /api/v1/contacts` · `POST /api/v1/contacts` · `DELETE /api/v1/contacts/:contactUserId`
Manages the authenticated user's persistent contacts list under `auth.uid() = owner_id` RLS.

### `GET /api/v1/conversations` · `POST /api/v1/conversations/direct`
Lists conversations sorted by recent activity (`last_message_at desc`) including `unreadCount` and `peerLastReadAt` via `get_conversation_sync_state` RPC, or atomically opens/creates a 1:1 direct conversation (`get_or_create_direct_conversation`).

### `GET /api/v1/conversations/:id/messages` · `POST /api/v1/conversations/:id/messages` · `GET /api/v1/conversations/:id/messages/:messageId` · `POST /api/v1/conversations/:id/read`
Cursor-paginated history retrieval (`?before=...&limit=...`), delta catch-up sync after reconnect (`?after=...&limit=...`), single-message attachment hydration for Realtime updates, idempotent text/media/voice message sending (`body`, `kind`, `attachmentIds`, `clientNonce`), and monotonic read-receipt updates (`readUntil` -> `mark_conversation_read` RPC) strictly gated by conversation membership RLS.

### `POST /api/v1/conversations/:id/attachments/upload-session` · `GET /api/v1/attachments/:attachmentId` · `DELETE /api/v1/attachments/:attachmentId` · `POST /api/v1/attachments/:attachmentId/receipt`
Allocates a private-bucket signed upload session (`attachments/<convId>/<uid>/<attId>.<ext>`, 30-day server TTL, blocks uploads cleanly at >=95% storage quota without blocking text messages), issues short-lived member-gated signed view/download URLs (`?download=1`), cancels/deletes uncommitted uploads, and records recipient receipt confirmation (`early_delete_after` 15-min grace cleanup).

### `PATCH /api/v1/conversations/:id/messages/:messageId` · `DELETE /api/v1/conversations/:id/messages/:messageId`
Edits the text body of the sender's own message (`is_edited` + `edited_at`), or soft-deletes the sender's own message and removes its attachments from storage.

### `POST /api/v1/conversations/:id/pin` · `PATCH /api/v1/conversations/:id/preferences` · `POST /api/v1/conversations/:id/delivered`
Pins/unpins a message in a conversation, toggles per-member mute/pin chat flags, and updates monotonic `last_delivered_at` delivery timestamps.

### `GET /api/v1/storage/quota`
Returns live bucket byte count and threshold status (`ok` / `warning` >=70% / `critical` >=85% / `blocked` >=95%).

### `GET /api/v1/notifications` · `POST /api/v1/notifications` · `GET/PATCH /api/v1/notifications/preferences` · `POST/DELETE /api/v1/notifications/push`
Manages the authenticated user's persistent notifications feed, read markers, sound/browser alert preferences, and Web Push subscriptions.

### `GET /api/v1/blocks` · `POST /api/v1/blocks` · `DELETE /api/v1/blocks/:userId`
Lists, adds, or removes user-to-user blocks enforced across `user_blocks` and direct conversation creation.

### `DELETE /api/v1/account`
Self-service account removal cleaning avatars, attachments, contacts, notifications, blocks, and personal profile fields (deleting `auth.users` when `SUPABASE_SERVICE_ROLE_KEY` is configured or scrubbing PII + signing out).

### `POST /api/v1/internal/cleanup-media`
Server-only scheduled cleanup endpoint (`Bearer CRON_SECRET` + `SUPABASE_SERVICE_ROLE_KEY`, paired with Edge Function `cleanup-expired-media`) deleting expired 30-day and early-confirmed objects from private `attachments` storage without touching permanent avatars.

## 4. Profile Privacy, Multi-Photo Gallery, Groups, Channels & Topics (Stage 6)

### `GET / POST /api/v1/profiles/photos` · `PATCH / DELETE /api/v1/profiles/photos/:photoId` · `POST /api/v1/profiles/presence`
Manages primary, gallery, and `public_fallback` profile photos in `profile_photos`, optional `birthDate` / `showBioInProfile`, and throttled `last_seen_at` presence updates (`POST /api/v1/profiles/presence`).

### `GET / POST / DELETE /api/v1/privacy/exceptions` · `GET /api/v1/privacy/preview?viewerUserId=...`
Manages per-user `always_allow` / `never_allow` exceptions across the 10 privacy controls (`avatar`, `bio`, `birth_date`, `last_seen`, `online`, `search`, `first_message`, `group_invite`, `shared_groups`, `profile_posts`) and previews the caller's own profile through another user's eyes via `get_visible_profiles_batch`.

### `GET / POST /api/v1/conversations/community` · `POST /api/v1/conversations/join`
Searches public groups/channels (`?q=...`), creates public or private groups and channels (`create_group_or_channel`), and joins by `conversationId` or invite `code` (`join_public_conversation`, `join_conversation_by_invite`).

### `PATCH /api/v1/conversations/:id/details` · `POST /api/v1/conversations/:id/avatar` · `POST /api/v1/conversations/:id/leave` · `POST /api/v1/conversations/:id/transfer-ownership`
Updates group/channel title, description, public `@username`, `hideMembers`, `topicsEnabled`, default member permissions, or channel `linkedDiscussionGroupId`; uploads group/channel avatar under `avatars/conv/:id/...`; leaves a community; or transfers ownership.

### `GET / POST /api/v1/conversations/:id/members` · `PATCH / DELETE /api/v1/conversations/:id/members/:userId` · `GET / DELETE /api/v1/conversations/:id/bans`
Paginated searchable member directory (respecting `hide_members` RLS), member invitations (respecting `group_invite` privacy), temporary restrictions (`10m` / `1h` / `24h`), granular admin permission assignments, kick/ban, and unban management.

### `GET / POST / DELETE /api/v1/conversations/:id/invites` · `GET / POST /api/v1/conversations/:id/topics` · `PATCH / DELETE /api/v1/conversations/:id/topics/:topicId`
Manages revocable invite links with expiration/max-use limits and Forum Topics (`iconEmoji`, `iconColor`, pin, close/reopen, per-member mute, delete).

### `POST /api/v1/conversations/:id/messages/:messageId/reactions` · `POST /api/v1/conversations/:id/views`
Toggles message emoji reactions (`message_reactions`), records deduplicated channel post views (`record_channel_post_views`), and supports `?topicId=...`, `?threadRootMessageId=...` (channel comments), and `?q=...` message history search on `GET /api/v1/conversations/:id/messages`.

## 5. Planned Future Endpoints

- Rich Calls, Stories & E2EE: `POST /api/v1/calls`, `GET /api/v1/stories`, `POST /api/v1/e2ee/keys`
