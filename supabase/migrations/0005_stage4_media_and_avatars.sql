-- ============================================================================
-- MUSEY Migration 0005: Temporary Media Storage (30d TTL) & Permanent Avatars
-- Idempotent migration building on 0001–0004 with strict RLS & safe cleanup.
-- ============================================================================

-- 1. Extend messages table to support media and voice messages (optional caption)
alter table public.messages
  alter column body drop not null;

alter table public.messages
  drop constraint if exists messages_kind_check;

alter table public.messages
  add constraint messages_kind_check
  check (kind in ('text', 'media', 'voice', 'system'));

alter table public.messages
  drop constraint if exists messages_body_check;

alter table public.messages
  add constraint messages_body_check
  check (
    (
      kind in ('media', 'voice')
      and (body is null or char_length(trim(body)) <= 4000)
    )
    or (
      kind not in ('media', 'voice')
      and body is not null
      and char_length(trim(body)) between 1 and 4000
    )
  );

-- 2. Update message insert trigger to set readable fallback previews for media/voice
create or replace function public.handle_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  trimmed_body text := nullif(trim(coalesce(new.body, '')), '');
  preview_text text;
begin
  if trimmed_body is not null then
    preview_text := left(trimmed_body, 140);
  elsif new.kind = 'voice' then
    preview_text := '[voice]';
  elsif new.kind = 'media' then
    preview_text := '[media]';
  else
    preview_text := '';
  end if;

  update public.conversations
  set
    last_message_id = new.id,
    last_message_preview = preview_text,
    last_message_sender_id = new.sender_id,
    last_message_at = new.created_at,
    updated_at = now()
  where id = new.conversation_id;

  update public.conversation_members
  set last_read_at = greatest(coalesce(last_read_at, '-infinity'::timestamptz), new.created_at)
  where conversation_id = new.conversation_id
    and user_id = new.sender_id;

  return new;
end;
$$;

-- 3. Ephemeral media attachment metadata table (WhatsApp-style 30-day retention)
create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  uploader_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('image', 'video', 'document', 'voice')),
  storage_bucket text not null default 'attachments' check (storage_bucket = 'attachments'),
  storage_path text not null unique,
  file_name text not null check (char_length(trim(file_name)) between 1 and 255),
  mime_type text not null check (char_length(trim(mime_type)) between 3 and 127),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 52428800),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  waveform jsonb,
  status text not null default 'uploading' check (status in ('uploading', 'ready', 'expired', 'failed')),
  expires_at timestamptz not null default (now() + interval '30 days'),
  deleted_from_storage_at timestamptz,
  cleanup_attempts integer not null default 0,
  last_cleanup_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists message_attachments_message_idx
  on public.message_attachments (message_id)
  where message_id is not null;

create index if not exists message_attachments_conv_created_idx
  on public.message_attachments (conversation_id, created_at desc);

create index if not exists message_attachments_cleanup_due_idx
  on public.message_attachments (expires_at asc)
  where deleted_from_storage_at is null and status in ('ready', 'expired', 'failed');

create index if not exists message_attachments_stale_uploads_idx
  on public.message_attachments (created_at asc)
  where deleted_from_storage_at is null and status = 'uploading' and message_id is null;

create or replace function public.set_current_timestamp_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_message_attachments_updated_at on public.message_attachments;
create trigger set_message_attachments_updated_at
  before update on public.message_attachments
  for each row
  execute function public.set_current_timestamp_updated_at();

grant select, insert, update, delete on public.message_attachments to authenticated;

alter table public.message_attachments enable row level security;

drop policy if exists "message_attachments_select_member" on public.message_attachments;
create policy "message_attachments_select_member"
  on public.message_attachments
  for select
  to authenticated
  using (public.is_conversation_member(conversation_id, auth.uid()));

drop policy if exists "message_attachments_insert_own_member" on public.message_attachments;
create policy "message_attachments_insert_own_member"
  on public.message_attachments
  for insert
  to authenticated
  with check (
    auth.uid() = uploader_id
    and status = 'uploading'
    and message_id is null
    and public.is_conversation_member(conversation_id, auth.uid())
  );

drop policy if exists "message_attachments_update_own_member" on public.message_attachments;
create policy "message_attachments_update_own_member"
  on public.message_attachments
  for update
  to authenticated
  using (
    auth.uid() = uploader_id
    and public.is_conversation_member(conversation_id, auth.uid())
  )
  with check (
    auth.uid() = uploader_id
    and public.is_conversation_member(conversation_id, auth.uid())
  );

drop policy if exists "message_attachments_delete_own_uploading" on public.message_attachments;
create policy "message_attachments_delete_own_uploading"
  on public.message_attachments
  for delete
  to authenticated
  using (
    auth.uid() = uploader_id
    and message_id is null
    and status in ('uploading', 'failed')
  );

-- 4. Private Storage bucket for temporary chat attachments (NEVER public)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments',
  'attachments',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/avif',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/json',
    'application/zip',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 52428800,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "attachments_select_member" on storage.objects;
create policy "attachments_select_member"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid())
  );

drop policy if exists "attachments_insert_own_member" on storage.objects;
create policy "attachments_insert_own_member"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid())
  );

drop policy if exists "attachments_delete_own" on storage.objects;
create policy "attachments_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- 5. Server-side idempotent cleanup helpers (service_role / scheduled worker only)
-- Never removes active uploads (< 24h old while message_id is null).
create or replace function public.claim_expired_attachments_for_cleanup(
  batch_limit integer default 200
)
returns table (
  id uuid,
  storage_bucket text,
  storage_path text,
  message_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  safe_limit integer := least(greatest(coalesce(batch_limit, 200), 1), 500);
begin
  return query
  with due as (
    select a.id
    from public.message_attachments a
    where a.deleted_from_storage_at is null
      and a.cleanup_attempts < 10
      and (
        (
          a.status in ('ready', 'expired', 'failed')
          and a.expires_at <= now()
        )
        or (
          a.status = 'uploading'
          and a.message_id is null
          and a.created_at <= now() - interval '24 hours'
        )
      )
    order by a.expires_at asc, a.created_at asc
    limit safe_limit
    for update skip locked
  )
  select
    a.id,
    a.storage_bucket,
    a.storage_path,
    a.message_id
  from public.message_attachments a
  join due on due.id = a.id;
end;
$$;

revoke all on function public.claim_expired_attachments_for_cleanup(integer) from public, anon, authenticated;
grant execute on function public.claim_expired_attachments_for_cleanup(integer) to service_role;

create or replace function public.mark_attachment_cleanup_result(
  att_id uuid,
  succeeded boolean,
  error_text text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if succeeded then
    delete from public.message_attachments
    where id = att_id
      and message_id is null;

    if not found then
      update public.message_attachments
      set
        status = 'expired',
        deleted_from_storage_at = now(),
        last_cleanup_error = null,
        updated_at = now()
      where id = att_id;
    end if;
  else
    update public.message_attachments
    set
      cleanup_attempts = cleanup_attempts + 1,
      last_cleanup_error = left(coalesce(error_text, 'Storage deletion error'), 500),
      updated_at = now()
    where id = att_id;
  end if;
end;
$$;

revoke all on function public.mark_attachment_cleanup_result(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.mark_attachment_cleanup_result(uuid, boolean, text) to service_role;

-- 6. Publish attachment status changes (e.g. expired) over Realtime
alter table public.message_attachments replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'message_attachments'
  ) then
    alter publication supabase_realtime add table public.message_attachments;
  end if;
end $$;
