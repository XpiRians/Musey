# MUSEY — Architecture & Delivery Roadmap

## 1. Product Vision & Identity

**MUSEY** is an independent, multi-platform messaging platform engineered for Web first, with a backend and API architecture built from day one so future **Android** and **Windows** native clients consume the exact same accounts, contacts, conversations, messages, media, and notifications without rewriting backend logic.

### Visual Identity (Original, Non-Telegram)
- **Brand Mark**: Geometric twin-ribbon prism forming an abstract "M" resonance wave (custom SVG, zero borrowed icons or paper-plane motifs).
- **Design Language**: Editorial dark-first & crisp daylight dual-theme system.
  - **Dark Palette**: Deep obsidian canvas (`#090C12`), elevated graphite panes (`#111622`, `#161D2D`), subtle hairline dividers (`rgba(226,232,240,0.09)`), primary electric indigo-cobalt accent (`#6882FF`), cyan presence pulse (`#2DD4BF`).
  - **Light Palette**: Warm alabaster canvas (`#F3F5FA`), pure elevated surfaces (`#FFFFFF`), slate ink typography (`#0F172A`), soft border hairlines (`rgba(15,23,42,0.09)`), cobalt accent (`#3B57F6`).
- **Typography**: `Manrope` (Latin + Cyrillic UI) paired with `JetBrains Mono` (handles, timestamps, IDs).
- **Localization**: Full Russian (`ru`) and English (`en`) dictionary-based i18n persisted in user profiles (`preferred_locale`) and browser storage/cookies.

---

## 2. System Architecture (Web + Android + Windows Shared Core)

```
┌──────────────────────────────────────────────────────────────────────┐
│                         CLIENT PLATFORMS                             │
│   Next.js Web App        Android (Kotlin)        Windows (WinUI/C++) │
│   (SSR + CSR UI)         (Future Native)         (Future Native)     │
└─────────┬───────────────────────┬───────────────────────┬────────────┘
          │ Cookie / Bearer JWT   │ Bearer JWT            │ Bearer JWT
          ▼                       ▼                       ▼
┌──────────────────────────────────────────────────────────────────────┐
│                MUSEY API LAYER (/api/v1/* + OpenAPI)                 │
│  - Thin Next.js Route Handlers (transport only)                      │
│  - Accepts BOTH HTTP-only SSR cookies AND Authorization: Bearer JWT  │
│  - Zod request validation & standardized JSON envelopes              │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │
                                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│              PLATFORM-AGNOSTIC DOMAIN SERVICES (src/server)          │
│  AuthService · ProfileService · DiscoveryService · ContactService    │
│  ConversationService · MessageService · AttachmentService            │
│  (Zero React/DOM dependencies; uses user-scoped Supabase client)     │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │
                                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│                         SUPABASE PLATFORM                            │
│  Auth (GoTrue) · PostgreSQL + Strict RLS · Realtime · Storage        │
└──────────────────────────────────────────────────────────────────────┘
```

### Architectural & Security Guarantees
1. **Strict Separation of Concerns**:
   - `src/contracts/`: Pure TypeScript interfaces, DTOs, password policy, error codes, and Realtime schemas (zero React/Next.js dependencies).
   - `src/i18n/`: Shared localization dictionaries (`en` / `ru`) and server/client locale resolution.
   - `src/server/`: Pure backend services, validation schemas, auth context (`Cookie` or `Bearer` JWT), rate limiting, and Supabase server queries.
   - `src/app/api/v1/`: Versioned REST endpoints delegating to `src/server/`.
   - `src/client/`: Web HTTP client, theme/locale controllers, and Supabase Realtime listeners.
   - `src/components/` & `src/app/`: Presentation & App Router pages.
2. **Security-First Supabase Integration**:
   - Never expose `service_role` or secret keys in client code or bundles.
   - All server endpoints create user-scoped Supabase clients bound to the caller's verified JWT so PostgreSQL RLS always enforces isolation (`auth.uid()`).
   - Never expose user `email` in public profiles, `@username` search, contacts, or conversation peer projections.

---

## 3. Consolidated Delivery Roadmap

### Stage 1 — Foundation, Branding & Core Workspace Shell [COMPLETED]
- Next.js App Router + TypeScript + Tailwind CSS project initialization.
- Original MUSEY SVG brand mark, dual light/dark theme engine with pre-paint FOUC prevention, responsive 3-zone desktop/mobile shell, and `/api/v1/health` + `/api/v1/roadmap` contracts.

### Stage 2 — Authentication, Registration, Verification & Passwords [COMPLETED]
- `@supabase/ssr` browser/server integration, Next.js `proxy.ts` session refresh and route protection, and PKCE `/auth/callback`.
- Email registration, verification, login, logout, password recovery/reset, memorable password policy with breach blocklist & 4-level strength meter.
- Migration `0001_profiles_and_auth.sql` (`public.profiles`, case-insensitive `username_lower` unique index, atomic signup trigger, RLS policies).

### Stage 3 — Localization, Profiles/Avatars, Discovery, Contacts & Real-Time Private Chats [IMPLEMENTED — MIGRATION 0004 PENDING]
- Full Russian & English (`ru` / `en`) localization across Auth, Settings, Contacts, Search, Chats, and error codes (persisted in `profiles.preferred_locale` and cookies/storage).
- Complete profile management: editable display name, `@username` rename, bio, and Supabase Storage `avatars` upload/replace/delete with format & size validation, plus viewing other users' public profiles.
- Rate-limited server-side user search by `@username` (case-insensitive, partial matching, anti-scraping RPC, zero email leakage).
- Persistent `contacts` management (list, add, remove, open profile, start chat).
- Persistent 1:1 private messaging (`conversations`, `conversation_members`, `messages` tables with strict RLS, deterministic `direct_key` deduplication, idempotent `client_nonce`, history pagination, conversation search, and live Supabase Realtime delivery, typing indicators, unread counters, and read receipts).

### Stage 4 — Media Attachments (30-Day Ephemeral Storage) & Avatar Crop Editor [IMPLEMENTED — MIGRATION 0005 PENDING]
- Private Supabase Storage bucket `attachments` (30-day server TTL, `public = false`, member-gated signed URLs, magic-byte validation, dangerous extension blocklist).
- Photos (thumbnail + lightbox viewer + download), videos (inline player + download), recorded voice notes (MediaRecorder + waveform bars + custom player), and documents (ext/size card + download) with pre-send staging, XHR `%` progress, cancel, retry, and live Realtime hydration.
- Circular avatar crop/pan/zoom editor (`AvatarCropModal`) with live preview, permanent `avatars` storage, and live Realtime propagation across profile, contacts, chats, and open modals.
- Scheduled idempotent cleanup (`supabase/functions/cleanup-expired-media/index.ts`, `POST /api/v1/internal/cleanup-media`, and Postgres `SKIP LOCKED` cleanup RPCs).

### Stage 5 — Groups, Channels, Organization, Notifications & Privacy [PLANNED]
- Group chats and broadcast channels with role-based permissions (`owner`, `admin`, `member`, `subscriber`), invite links, archived chats, and chat folders.
- Persistent `notifications` table + Realtime sync, user blocking (`user_blocks`), granular privacy settings, interactive polls, and bot API foundations.

### Stage 6 — Real-Time Calls, Stories & E2EE Secret Chats [PLANNED]
- WebRTC 1:1 voice & video calls via Supabase Realtime signaling.
- 24-hour expiring Stories (`stories`, `story_views`), stickers/GIFs, and client-side WebCrypto E2EE Secret Chats.

### Stage 7 — Security Audit, OpenAPI Contracts & Production Hardening [PLANNED]
- Full cross-user RLS penetration test suite, OpenAPI 3.1 export (`docs/openapi.yaml`) for Android & Windows native clients, strict CSP, external rate-limit backing, and production audit.
