-- ============================================================================
-- MUSEY Migration 0004: Complete Realtime Publications, Read Receipts & Sync
-- Idempotent migration building on 0001–0003 with strict RLS preserved.
-- ============================================================================

-- 1. Ensure FULL replica identity so Realtime UPDATE/DELETE payloads carry full context
alter table public.messages replica identity full;
alter table public.conversations replica identity full;
alter table public.conversation_members replica identity full;
alter table public.contacts replica identity full;
alter table public.profiles replica identity full;

-- 2. Publish conversation_members, contacts, and profiles to supabase_realtime
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_members'
  ) then
    alter publication supabase_realtime add table public.conversation_members;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'contacts'
  ) then
    alter publication supabase_realtime add table public.contacts;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

-- 3. Allow members to update only their own conversation_members row (for last_read_at)
drop policy if exists "conversation_members_update_own" on public.conversation_members;
create policy "conversation_members_update_own"
  on public.conversation_members
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Keep sender's last_read_at aligned when inserting a message
create or replace function public.handle_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
  set
    last_message_id = new.id,
    last_message_preview = left(trim(new.body), 140),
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

-- 5. Safe monotonic read-receipt RPC (never allows spoofing future time or non-member access)
create or replace function public.mark_conversation_read(
  conv_id uuid,
  read_until timestamptz default now()
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  effective_ts timestamptz;
  updated_ts timestamptz;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.is_conversation_member(conv_id, caller_id) then
    raise exception 'Access denied to conversation.' using errcode = '42501';
  end if;

  effective_ts := least(coalesce(read_until, now()), now());

  update public.conversation_members
  set last_read_at = greatest(coalesce(last_read_at, '-infinity'::timestamptz), effective_ts)
  where conversation_id = conv_id
    and user_id = caller_id
  returning last_read_at into updated_ts;

  return updated_ts;
end;
$$;

revoke all on function public.mark_conversation_read(uuid, timestamptz) from public;
grant execute on function public.mark_conversation_read(uuid, timestamptz) to authenticated;

-- 6. Fast sync-state RPC for unread counters and peer read receipts per conversation
create or replace function public.get_conversation_sync_state()
returns table (
  conversation_id uuid,
  unread_count integer,
  my_last_read_at timestamptz,
  peer_last_read_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    cm_me.conversation_id,
    (
      select count(*)::integer
      from public.messages m
      where m.conversation_id = cm_me.conversation_id
        and m.sender_id <> auth.uid()
        and m.deleted_at is null
        and m.created_at > coalesce(cm_me.last_read_at, '-infinity'::timestamptz)
    ) as unread_count,
    cm_me.last_read_at as my_last_read_at,
    (
      select max(cm_peer.last_read_at)
      from public.conversation_members cm_peer
      where cm_peer.conversation_id = cm_me.conversation_id
        and cm_peer.user_id <> auth.uid()
    ) as peer_last_read_at
  from public.conversation_members cm_me
  where auth.uid() is not null
    and cm_me.user_id = auth.uid();
$$;

revoke all on function public.get_conversation_sync_state() from public;
grant execute on function public.get_conversation_sync_state() to authenticated;
