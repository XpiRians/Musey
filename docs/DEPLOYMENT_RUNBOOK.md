# Musey — Production Deployment, Security & Recovery Runbook

## 1. Required & Optional Environment Variables

Configure these in your hosting environment (`.env.local` locally, encrypted platform secrets in production):

| Variable | Scope | Required | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public / Server | Yes | Supabase project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public / Server | Yes | Supabase publishable `anon` key (safe for browser with RLS enforced) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Recommended | Needed only for hard `auth.admin.deleteUser` account removal & cleanup scripts; **never** prefix with `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public / Browser | Optional | Enables browser Web Push `PushManager.subscribe` in Notifications settings |

> Security rule: verify before deploy that no secret (`SUPABASE_SERVICE_ROLE_KEY`, `sb_secret_`, `.env.local`) is committed to Git or bundled into `.next/static`.

---

## 2. Database Migrations & Storage Setup

1. Apply all migrations in chronological order inside **Supabase Dashboard → SQL Editor**:
   - `supabase/migrations/0001_stage2_auth_profiles.sql`
   - `supabase/migrations/0002_stage3_discovery_contacts_chats.sql`
   - `supabase/migrations/0003_stage3_rls_and_realtime_fixes.sql`
   - `supabase/migrations/0004_stage3_rpc_grant_fix.sql`
   - `supabase/migrations/0005_stage4_media_and_avatars.sql`
   - `supabase/migrations/0006_final_messenger_features.sql`
2. Confirm both Storage buckets exist:
   - `avatars` (public read, user-folder write/delete RLS)
   - `attachments` (private, signed URLs only, ephemeral retention)
3. Deploy the Edge Function for expired & early-confirmed attachment cleanup:
   - `supabase functions deploy cleanup-expired-media`
   - Schedule via Supabase Cron / `pg_cron` every 15 minutes (or hourly) calling the Edge Function with a server-side Bearer secret / service role header.

---

## 3. Quota Optimization (Free Supabase Storage)

- Client photo compression (`optimizePhotoBeforeUpload`) automatically scales non-GIF photos to max 1920px and re-encodes as WebP/JPEG before upload unless **"Send original"** is checked.
- `confirm_attachment_receipt(att_id)` tracks downloads per conversation recipient; once all recipients confirm download, `early_delete_after = now() + 15 minutes` schedules fast cleanup without blocking sender history.
- `get_storage_usage_stats` monitors free 512 MiB storage thresholds:
  - `>= 70%`: UI warning notice
  - `>= 85%`: stale pending uploads cleaned aggressively (`1 hour` cutoff)
  - `>= 95%`: new media uploads pause cleanly (`QUOTA_EXCEEDED`), **text messages continue working normally**.

---

## 4. Monitoring & Health Checks

- Poll `GET /api/v1/health` externally every 60s (`status: "healthy"`, `supabaseConfigured: true`, HTTP `200`).
- Monitor Supabase Dashboard → **Reports / API / Realtime / Storage** for WebSocket connection spikes, Storage usage %, and Postgres 4xx/5xx rates.
- On Next.js server logs, watch for HTTP `429` (`RATE_LIMITED`), `403` (`CSRF` origin mismatch), and uncaught `500` errors.

---

## 5. Backups & Disaster Recovery

- Enable daily automated PostgreSQL backups / Point-in-Time Recovery (PITR) in Supabase Dashboard → **Database → Backups**.
- Before running any schema migration, take an on-demand snapshot via `pg_dump` or Supabase backup.
- Attachments are explicitly temporary (`30 days` max); user text history and profiles remain backed up in Postgres.

---

## 6. Restart & Crash Recovery Checklist

1. Stop lingering Node processes listening on port `3000`.
2. Remove stale `.next` cache (`rd /s /q .next` or run `Запустить Musey.bat`, which checks build integrity automatically).
3. Run `npm run typecheck && npm run lint && npm run build`.
4. Start the server (`npm run start` or `Запустить Musey.bat`) and verify:
   - `GET /api/v1/health` → `200 OK`
   - `GET /auth/login` → `200 OK`
   - `GET /legal/privacy` & `GET /legal/terms` → `200 OK`
   - Unauthenticated `GET /api/v1/conversations` → `401 UNAUTHORIZED`
