# MUSEY — Stage 2 Status Report

## Scope: Authentication, Registration, Email Verification, Recovery & User Profiles

### Implemented Functionality
- **Supabase SSR & Native-Compatible Client Layer**:
  - [src/server/supabase/client.ts](file:///e:/musey/src/server/supabase/client.ts): Request-scoped `@supabase/ssr` cookie client, Bearer JWT token client (`Authorization: Bearer <token>` for future Android/Windows clients), anonymous RPC client, and `getAuthenticatedContext()` verifying caller identity via `supabase.auth.getUser()` and `email_confirmed_at`.
  - [src/client/supabase.ts](file:///e:/musey/src/client/supabase.ts): Singleton browser client using only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
  - [src/proxy.ts](file:///e:/musey/src/proxy.ts): Next.js 16 proxy refreshing auth cookies, redirecting unauthenticated requests on `/` to `/auth/login?next=%2F`, redirecting unverified users to `/auth/verify`, and redirecting verified users away from `/auth/login`, `/auth/register`, and `/auth/forgot-password`.
- **Server-Side Validation, Security & Rate Limiting**:
  - [src/server/validation/auth.schemas.ts](file:///e:/musey/src/server/validation/auth.schemas.ts) & [src/contracts/password-policy.ts](file:///e:/musey/src/contracts/password-policy.ts): Shared Zod validation for email, memorable passwords (`8–128` chars without mandatory uppercase/digit/symbol combinations, blocking common compromised/leaked passwords, sequential runs, and email/username matches, paired with a 4-level strength meter), confirmation matching, `^[A-Za-z0-9_]{3,32}$` usernames, reserved word filtering, display name (`1–64`), and bio (`0–280`).
  - [src/server/http/security.ts](file:///e:/musey/src/server/http/security.ts): Same-origin CSRF check on cookie-based mutations.
  - [src/server/http/redirect.ts](file:///e:/musey/src/server/http/redirect.ts): Relative path sanitizer preventing open redirects.
  - [src/server/http/rate-limit.ts](file:///e:/musey/src/server/http/rate-limit.ts): Per-instance sliding-window rate limiter on auth endpoints and username checks (note: multi-instance production deployments require external Redis/WAF rate limiting).
- **Backend Services & API Endpoints (`/api/v1/*`)**:
  - [src/server/services/auth.service.ts](file:///e:/musey/src/server/services/auth.service.ts) & [src/server/services/profile.service.ts](file:///e:/musey/src/server/services/profile.service.ts)
  - `POST /api/v1/auth/register`
  - `POST /api/v1/auth/login` (returns session cookies for Web; includes `accessToken` when `X-Musey-Platform` is `android` or `windows`)
  - `POST /api/v1/auth/logout`
  - `POST /api/v1/auth/resend-verification`
  - `POST /api/v1/auth/forgot-password`
  - `POST /api/v1/auth/reset-password`
  - `GET /api/v1/auth/session`
  - `GET /api/v1/usernames/check?username=...`
  - `GET /api/v1/profiles/me` and `PATCH /api/v1/profiles/me`
  - `GET /auth/callback` ([src/app/auth/callback/route.ts](file:///e:/musey/src/app/auth/callback/route.ts)) handling PKCE `code`, `token_hash` + `type`, and expired/invalid link redirects.
- **Auth Pages & Workspace Integration**:
  - [src/app/auth/login/page.tsx](file:///e:/musey/src/app/auth/login/page.tsx), [src/app/auth/register/page.tsx](file:///e:/musey/src/app/auth/register/page.tsx), [src/app/auth/verify/page.tsx](file:///e:/musey/src/app/auth/verify/page.tsx), [src/app/auth/forgot-password/page.tsx](file:///e:/musey/src/app/auth/forgot-password/page.tsx), [src/app/auth/reset-password/page.tsx](file:///e:/musey/src/app/auth/reset-password/page.tsx)
  - Protected `/` workspace ([src/app/page.tsx](file:///e:/musey/src/app/page.tsx)), user initials in [NavRail.tsx](file:///e:/musey/src/components/messenger/NavRail.tsx), and editable Account & Profile settings + Sign out in [SettingsWorkspace.tsx](file:///e:/musey/src/components/messenger/SettingsWorkspace.tsx).

### Database Migrations & RLS Policies Created
- Migration file: [supabase/migrations/0001_profiles_and_auth.sql](file:///e:/musey/supabase/migrations/0001_profiles_and_auth.sql) (documented in [supabase/README.md](file:///e:/musey/supabase/README.md)).
- Table `public.profiles`: `id` (`uuid PK -> auth.users(id) on delete cascade`), `username`, `username_lower` (`generated always as (lower(username)) stored`), `display_name`, `avatar_url`, `bio`, `created_at`, `updated_at`.
- Constraints & indexes: `profiles_username_format` regex check, `profiles_display_name_length`, `profiles_bio_length`, unique index `profiles_username_lower_uidx` on `(username_lower)`, `profiles_updated_at_idx`.
- Triggers & functions: `handle_new_user()` (`SECURITY DEFINER`, atomic profile insert on `auth.users` signup protecting against concurrent username race conditions), `handle_profile_update()` (`id` and `created_at` immutability + `updated_at`), `is_username_available(text)` (`SECURITY DEFINER`, returns boolean only without exposing emails or user IDs).
- RLS policies on `public.profiles`:
  - `profiles_select_own` (`SELECT` for `authenticated` where `auth.uid() = id`)
  - `profiles_insert_own` (`INSERT` for `authenticated` with check `auth.uid() = id`)
  - `profiles_update_own` (`UPDATE` for `authenticated` using `auth.uid() = id` with check `auth.uid() = id`)

### Tests Performed & Results

#### Passed
- `npm.cmd run typecheck` (`tsc --noEmit`): passed (0 errors).
- `npm.cmd run lint` (`eslint .`): passed (0 errors, 0 warnings).
- `npm.cmd run build` (`next build`): passed, compiled all Stage 2 routes and `proxy.ts`.
- Secret scan on `src/` and `.next/static`: zero `service_role`, `SUPABASE_SERVICE_ROLE`, or `eyJhbGci` occurrences.
- **Protected pages & endpoints**:
  - `GET /` unauthenticated -> `307` redirect to `/auth/login?next=%2F`.
  - `GET /api/v1/auth/session` unauthenticated -> `401 UNAUTHORIZED`.
  - `GET /api/v1/profiles/me` and `PATCH /api/v1/profiles/me` unauthenticated -> `401 UNAUTHORIZED`.
  - `PATCH /api/v1/profiles/me` with forged Bearer JWT -> `401 UNAUTHORIZED`.
  - `POST /api/v1/auth/reset-password` unauthenticated -> `401 INVALID_OR_EXPIRED_TOKEN`.
- **CSRF, Open Redirect & Input Validation**:
  - `POST /api/v1/auth/login` with `Origin: https://evil.example` -> `403 FORBIDDEN`.
  - `GET /auth/callback?error=access_denied&error_code=otp_expired&next=//evil.com` -> `307` redirect to `/auth/verify?error=expired` (open redirect blocked).
  - `GET /auth/callback?type=recovery&error_code=otp_expired` -> `307` redirect to `/auth/reset-password?error=expired`.
  - Weak password & reserved username (`admin`) on `POST /api/v1/auth/register` -> `422 VALIDATION_ERROR`.
  - Malformed JSON on `POST /api/v1/auth/login` -> `400 BAD_REQUEST`.
- **Login with invalid credentials (live Supabase Auth)**:
  - `POST /api/v1/auth/login` with nonexistent email & wrong password -> `401 INVALID_CREDENTIALS` (`"Invalid email or password."`).
- **Browser UI & Responsive Verification (`http://localhost:3099`, desktop `1280x800` & mobile `390x844`)**:
  - Zero console errors across `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/verify?error=expired`, `/auth/reset-password`.
  - Verified dark/light theme toggle, show/hide password controls, client validation messages, and zero horizontal overflow on mobile.

#### Failed / Blocked Pending Remote DB Migration & Manual Dashboard Setup
- **`GET /api/v1/usernames/check?username=test_musey_check`**: returned HTTP `500` (`Could not find the function public.is_username_available(candidate) in the schema cache`) and `GET /rest/v1/profiles` returned `404 Not Found` because `0001_profiles_and_auth.sql` has not yet been applied to the remote Supabase database (only the publishable key is present; DDL requires project-owner SQL Editor or `supabase db push`).
- **Not yet verified end-to-end against live Supabase (pending migration `0001`, redirect URL setup, and real email inbox interaction)**:
  - Test 1: New user registration + automatic `profiles` creation.
  - Test 2: Duplicate email registration against live account.
  - Test 3 & 4: Duplicate username & case-insensitive uniqueness under DB constraints.
  - Test 5: Real email verification link click & token validation.
  - Test 6, 8 & 9: Login with verified credentials, page-reload session persistence, and logout.
  - Test 10 & 11: Real password recovery email & password reset completion.
  - Test 13 & 14: Live cross-user `profiles` RLS enforcement (`SELECT`/`UPDATE` across two verified accounts) and profile username/display-name/bio editing in Settings.

### Manual Supabase Dashboard Configuration Required
1. **Apply SQL Migration**: Open Supabase Dashboard (`lslmeowqhfxdsktmoayd`) -> **SQL Editor** -> run [0001_profiles_and_auth.sql](file:///e:/musey/supabase/migrations/0001_profiles_and_auth.sql).
2. **Configure Auth URLs**: Under **Authentication -> URL Configuration**:
   - **Site URL**: `http://localhost:3000` (and production URL later)
   - **Additional Redirect URLs**:
     - `http://localhost:3000/auth/callback`
     - `http://localhost:3000/auth/callback?*`
     - `http://localhost:3000/auth/verify`
     - `http://localhost:3000/auth/reset-password`

### Remaining Limitations
- In-memory rate limiter ([src/server/http/rate-limit.ts](file:///e:/musey/src/server/http/rate-limit.ts)) operates per Node process; multi-region/serverless production deployments require shared Redis/Upstash or edge WAF limits.
- Public username search (`GET /api/v1/users/search`), avatar storage uploads, and online presence are deferred to Stage 3 as planned.
