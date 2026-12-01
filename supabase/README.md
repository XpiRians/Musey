# MUSEY Supabase Migrations & Configuration

## 1. Applying Migrations

Migrations in `supabase/migrations/` are written to be **idempotent / repeatable**.

### Option A — Supabase Dashboard SQL Editor
1. Open your Supabase project (`https://supabase.com/dashboard/project/lslmeowqhfxdsktmoayd`).
2. Navigate to **SQL Editor** -> **New query**.
3. Run migrations in numerical order:
   - [0001_profiles_and_auth.sql](file:///e:/musey/supabase/migrations/0001_profiles_and_auth.sql) (already applied)
   - [0002_stage3_discovery_contacts_chats.sql](file:///e:/musey/supabase/migrations/0002_stage3_discovery_contacts_chats.sql) (Stage 3: localization, `avatars` storage bucket, user search RPC, `contacts`, `conversations`, `conversation_members`, `messages`, RLS, and Realtime publication)
   - [0003_stage3_grants_and_privacy.sql](file:///e:/musey/supabase/migrations/0003_stage3_grants_and_privacy.sql) (Stage 3: explicit `authenticated` table `GRANT`s with RLS preserved, plus persistent profile privacy settings and privacy-aware discovery/profile RPCs)
   - [0004_realtime_sync_and_read_receipts.sql](file:///e:/musey/supabase/migrations/0004_realtime_sync_and_read_receipts.sql) (Realtime `REPLICA IDENTITY FULL`, `conversation_members`/`contacts`/`profiles` publication, `mark_conversation_read` and `get_conversation_sync_state` RPCs for unread counters and live read receipts)
   - [0005_stage4_media_and_avatars.sql](file:///e:/musey/supabase/migrations/0005_stage4_media_and_avatars.sql) (Stage 4: `message_attachments` table with 30-day TTL & strict RLS, private `attachments` bucket, media/voice support on `messages`, idempotent cleanup RPCs, and Realtime publication)
   - [0006_final_messenger_features.sql](file:///e:/musey/supabase/migrations/0006_final_messenger_features.sql) (Final roadmap: `attachment_receipts` early-cleanup RPC + storage quota stats, message reply/forward/edit/delete/pin & delivery receipts, `notifications` + triggers, `user_preferences`, `user_blocks`, `push_subscriptions`, and `profiles.deleted_at`)
   - [0007_profiles_privacy_groups_channels.sql](file:///e:/musey/supabase/migrations/0007_profiles_privacy_groups_channels.sql) (Stage 6: multi-photo `profile_photos`, 10 server-enforced privacy settings + `profile_privacy_exceptions` + `profile_update_events` Realtime ping, `get_visible_profiles_batch`, groups/channels schema + trigger guards, `conversation_bans`, `conversation_invites`, `conversation_topics`, `message_reactions`, `channel_post_views`, and community `SECURITY DEFINER` RPCs)

### Option B — Supabase CLI
```bash
supabase link --project-ref lslmeowqhfxdsktmoayd
supabase db push
```

## 2. Required Supabase Auth Dashboard URL Settings

For email verification and password recovery links to land safely on MUSEY, configure the following in **Authentication -> URL Configuration**:

- **Site URL**: `http://localhost:3000` (replace with your production origin when deployed)
- **Additional Redirect URLs**:
  - `http://localhost:3000/auth/callback`
  - `http://localhost:3000/auth/callback?*`
  - `http://localhost:3000/auth/verify`
  - `http://localhost:3000/auth/reset-password`
  - Add your production domain equivalents (e.g. `https://musey.example.com/auth/callback`) before deploying.

## 3. Email Verification Behavior

- Supabase `mailer_autoconfirm` is disabled (`false`), so new accounts require email verification before accessing the `/` workspace.
- In **Authentication -> Email Templates** (Confirm signup / Reset password), ensure confirmation links pass `{{ .ConfirmationURL }}` (or PKCE `token_hash` to `/auth/callback`).

## 4. Scheduled 30-Day Media Cleanup (Stage 4)

Chat attachments expire after 30 days (`expires_at`), whereas permanent user avatars live separately in the `avatars` bucket.

1. Deploy Edge Function [supabase/functions/cleanup-expired-media/index.ts](file:///e:/musey/supabase/functions/cleanup-expired-media/index.ts):
   ```bash
   supabase functions deploy cleanup-expired-media --no-verify-jwt
   ```
   (Set secret `CLEANUP_CRON_SECRET` via `supabase secrets set CLEANUP_CRON_SECRET=...`).
2. Schedule periodic runs (hourly or daily) via **Supabase Dashboard -> Integrations -> Cron (`pg_cron` + `pg_net`)** invoking `https://lslmeowqhfxdsktmoayd.supabase.co/functions/v1/cleanup-expired-media` with `Authorization: Bearer <CLEANUP_CRON_SECRET>`.
3. Optionally, if hosting on a backend with server-only `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET`, `POST /api/v1/internal/cleanup-media` runs the identical idempotent cleanup batch.
