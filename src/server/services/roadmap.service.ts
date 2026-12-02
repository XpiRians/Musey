import type { StageProgressItem } from '@/contracts';

export const MUSEY_STAGE_ROADMAP: StageProgressItem[] = [
  {
    stage: 1,
    title: 'Foundation, Branding & Core Workspace Shell',
    status: 'completed',
    summary:
      'Original MUSEY visual identity, dual dark/light theme system, responsive 3-zone desktop/mobile shell, and shared API contracts.',
  },
  {
    stage: 2,
    title: 'Authentication, Verification & Password Security',
    status: 'completed',
    summary:
      'Supabase SSR + Bearer JWT auth, registration/login/recovery, memorable-password policy with breach checks, and profiles migration 0001.',
  },
  {
    stage: 3,
    title: 'Localization, Profiles/Avatars, Discovery, Contacts & 1:1 Chats',
    status: 'completed',
    summary:
      'RU/EN localization, Storage avatar uploads, rate-limited @username search, contacts, and persistent real-time private chats.',
  },
  {
    stage: 4,
    title: 'Rich Messaging Actions, Media Attachments & Read Receipts',
    status: 'completed',
    summary:
      'Private temporary 30-day Storage (with recipient receipt early cleanup & client photo optimization) for photos, videos, voice, and files; reply, forward, edit, delete, pin, and delivery/read receipts.',
  },
  {
    stage: 5,
    title: 'Notifications, Privacy, Blocking & Release Hardening',
    status: 'completed',
    summary:
      'Persistent notifications feed with Realtime & Web Push foundation, user blocking, self-service account deletion, rate-limit hardening, and legal disclosures.',
  },
  {
    stage: 6,
    title: 'Profile Privacy, Groups, Channels, Topics & Reactions',
    status: 'completed',
    summary:
      'Multi-photo profile gallery + public fallback, 10 server-enforced privacy controls with per-user exceptions & viewer preview, public/private groups and channels, granular admin & member permissions, forum topics, reactions, mentions, in-chat search, unique channel post views, and linked post comments.',
  },
  {
    stage: 7,
    title: 'Liquid Glass UI, WebRTC Calls, Video Notes & Profile Customization',
    status: 'completed',
    summary:
      'iOS 26/27 Liquid Glass visual system with 5 themes & custom chat wallpapers, 1:1 WebRTC voice/video calls, circular video notes, mobile swipe reply/forward with sender profiles, and fullscreen avatar gallery.',
  },
  {
    stage: 8,
    title: 'Security Audit, OpenAPI Contracts & Production Hardening',
    status: 'planned',
    summary:
      'Cross-user RLS penetration tests, OpenAPI 3.1 export for Android/Windows native clients, CSP/rate-limit hardening, and release audit.',
  },
];
