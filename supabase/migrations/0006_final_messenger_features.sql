-- ============================================================================
-- MUSEY Migration 0006: Storage Quota & Receipt Optimization, Rich Messaging,
-- Delivery Receipts, Notifications, Chat Mute/Pin, Blocking & Push Subscriptions
-- Idempotent migration building cleanly on 0001–0005 with strict RLS.
-- ============================================================================

-- 1. Attachment delivery confirmation receipts (early server deletion once all peers receive)
create table if not exists public.attachment_receipts (
  attachment_id uuid not null references public.message_attachments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  received_at timestamptz not null default now(),
  primary key (attachment_id, user_id)
);

alter table public.message_attachments
  add column if not exists all_recipients_received_at timestamptz;

alter table public.message_attachments
  add column if not exists early_delete_after timestamptz;

create index if not exists message_attachments_early_cleanup_idx
  on public.message_attachments (early_delete_after asc)
  where deleted_from_storage_at is null and early_delete_after is not null;

grant select, insert on public.attachment_receipts to authenticated;
alter table public.attachment_receipts enable row level security;

drop policy if exists "attachment_receipts_select_member" on public.attachment_receipts;
create policy "attachment_receipts_select_member"
  on public.attachment_receipts
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.message_attachments a
      where a.id = attachment_receipts.attachment_id
        and public.is_conversation_member(a.conversation_id, auth.uid())
    )
  );

drop policy if exists "attachment_receipts_insert_own_member" on public.attachment_receipts;
create policy "attachment_receipts_insert_own_member"
  on public.attachment_receipts
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.message_attachments a
      where a.id = attachment_receipts.attachment_id
        and public.is_conversation_member(a.conversation_id, auth.uid())
    )
  );

create or replace function public.confirm_attachment_receipt(att_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  att_row public.message_attachments%rowtype;
  missing_peers boolean;
  grace_ts timestamptz;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into att_row
  from public.message_attachments
  where id = att_id;

  if not found or not public.is_conversation_member(att_row.conversation_id, caller_id) then
    raise exception 'Access denied to attachment.' using errcode = '42501';
  end if;

  insert into public.attachment_receipts (attachment_id, user_id)
  values (att_id, caller_id)
  on conflict (attachment_id, user_id) do nothing;

  select exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = att_row.conversation_id
      and cm.user_id <> att_row.uploader_id
      and not exists (
        select 1
        from public.attachment_receipts ar
        where ar.attachment_id = att_id
          and ar.user_id = cm.user_id
      )
  ) into missing_peers;

  if not missing_peers and att_row.all_recipients_received_at is null then
    grace_ts := now() + interval '15 minutes';
    update public.message_attachments
    set
      all_recipients_received_at = now(),
      early_delete_after = least(expires_at, grace_ts),
      updated_at = now()
    where id = att_id
      and all_recipients_received_at is null;
  end if;

  return jsonb_build_object(
    'attachmentId', att_id,
    'allReceived', not missing_peers
  );
end;
$$;

revoke all on function public.confirm_attachment_receipt(uuid) from public, anon;
grant execute on function public.confirm_attachment_receipt(uuid) to authenticated;

-- 2. Storage usage monitoring & thresholds (70% warn, 85% aggressive cleanup, 95% pause uploads)
create or replace function public.get_storage_usage_stats(
  quota_limit_bytes bigint default 536870912
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, storage
as $$
declare
  used_attachments bigint := 0;
  used_avatars bigint := 0;
  total_used bigint := 0;
  active_count integer := 0;
  expired_count integer := 0;
  stale_count integer := 0;
  pct numeric;
  threshold_status text := 'ok';
begin
  if auth.uid() is null
     and current_setting('role', true) <> 'service_role'
     and coalesce(auth.role(), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin')
  then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select
    coalesce(sum(case when bucket_id = 'attachments' then coalesce((metadata ->> 'size')::bigint, 0) else 0 end), 0),
    coalesce(sum(case when bucket_id = 'avatars' then coalesce((metadata ->> 'size')::bigint, 0) else 0 end), 0)
  into used_attachments, used_avatars
  from storage.objects
  where bucket_id in ('attachments', 'avatars');

  select
    count(*) filter (where status = 'ready' and deleted_from_storage_at is null),
    count(*) filter (where status = 'expired' or deleted_from_storage_at is not null),
    count(*) filter (where status = 'uploading' and message_id is null and created_at <= now() - interval '1 hour')
  into active_count, expired_count, stale_count
  from public.message_attachments;

  total_used := used_attachments + used_avatars;
  pct := case when quota_limit_bytes > 0 then round((total_used::numeric / quota_limit_bytes::numeric) * 100, 2) else 0 end;

  if pct >= 95 then
    threshold_status := 'blocked';
  elsif pct >= 85 then
    threshold_status := 'critical';
  elsif pct >= 70 then
    threshold_status := 'warning';
  end if;

  return jsonb_build_object(
    'usedBytes', total_used,
    'attachmentsBytes', used_attachments,
    'avatarsBytes', used_avatars,
    'quotaBytes', quota_limit_bytes,
    'usagePercent', pct,
    'thresholdStatus', threshold_status,
    'activeAttachmentCount', active_count,
    'expiredAttachmentCount', expired_count,
    'staleUploadCount', stale_count
  );
end;
$$;

revoke all on function public.get_storage_usage_stats(bigint) from public, anon;
grant execute on function public.get_storage_usage_stats(bigint) to authenticated, service_role;

-- Upgrade cleanup batch claim to also handle early-deleted attachments after all recipients confirm
-- + shorter stale upload cutoff (1 hour under >=85% storage pressure, 24h otherwise).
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
set search_path = public, storage
as $$
declare
  safe_limit integer := least(greatest(coalesce(batch_limit, 200), 1), 500);
  usage_pct numeric := 0;
  stale_cutoff timestamptz;
begin
  if current_setting('role', true) <> 'service_role'
     and coalesce(auth.role(), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin')
  then
    raise exception 'Service role required.' using errcode = '42501';
  end if;

  select coalesce((public.get_storage_usage_stats() ->> 'usagePercent')::numeric, 0) into usage_pct;
  stale_cutoff := case
    when usage_pct >= 85 then now() - interval '1 hour'
    else now() - interval '24 hours'
  end;

  return query
  with due as (
    select a.id
    from public.message_attachments a
    where a.deleted_from_storage_at is null
      and a.cleanup_attempts < 10
      and (
        (
          a.status in ('ready', 'expired', 'failed')
          and (
            a.expires_at <= now()
            or (a.early_delete_after is not null and a.early_delete_after <= now())
          )
        )
        or (
          a.status = 'uploading'
          and a.message_id is null
          and a.created_at <= stale_cutoff
        )
      )
    order by coalesce(a.early_delete_after, a.expires_at) asc, a.created_at asc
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

-- 3. Rich Messaging (Replies, Forwarding, Pinning, Delivery status, Mute & Pin chats)
alter table public.messages
  add column if not exists reply_to_id uuid references public.messages (id) on delete set null;

alter table public.messages
  add column if not exists forwarded_from_message_id uuid references public.messages (id) on delete set null;

alter table public.messages
  add column if not exists forwarded_from_user_id uuid references public.profiles (id) on delete set null;

create index if not exists messages_reply_to_idx
  on public.messages (reply_to_id)
  where reply_to_id is not null;

alter table public.conversations
  add column if not exists pinned_message_id uuid references public.messages (id) on delete set null;

alter table public.conversations
  add column if not exists pinned_at timestamptz;

alter table public.conversations
  add column if not exists pinned_by uuid references public.profiles (id) on delete set null;

alter table public.conversation_members
  add column if not exists is_muted boolean not null default false;

alter table public.conversation_members
  add column if not exists is_pinned boolean not null default false;

alter table public.conversation_members
  add column if not exists last_delivered_at timestamptz;

-- Keep conversation last_message_preview consistent when messages are edited or soft-deleted
create or replace function public.handle_message_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  latest_msg public.messages%rowtype;
  preview_text text;
begin
  if new.edited_at is distinct from old.edited_at or new.deleted_at is distinct from old.deleted_at or new.body is distinct from old.body then
    select *
    into latest_msg
    from public.messages m
    where m.conversation_id = new.conversation_id
      and m.deleted_at is null
    order by m.created_at desc, m.id desc
    limit 1;

    if not found then
      update public.conversations
      set
        last_message_id = null,
        last_message_preview = null,
        last_message_sender_id = null,
        updated_at = now()
      where id = new.conversation_id;
    else
      if nullif(trim(coalesce(latest_msg.body, '')), '') is not null then
        preview_text := left(trim(latest_msg.body), 140);
      elsif latest_msg.kind = 'voice' then
        preview_text := '[voice]';
      elsif latest_msg.kind = 'media' then
        preview_text := '[media]';
      else
        preview_text := '';
      end if;

      update public.conversations
      set
        last_message_id = latest_msg.id,
        last_message_preview = preview_text,
        last_message_sender_id = latest_msg.sender_id,
        last_message_at = latest_msg.created_at,
        updated_at = now()
      where id = new.conversation_id;
    end if;

    if new.deleted_at is not null then
      update public.conversations
      set
        pinned_message_id = null,
        pinned_at = null,
        pinned_by = null
      where id = new.conversation_id
        and pinned_message_id = new.id;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_message_updated on public.messages;
create trigger on_message_updated
  after update on public.messages
  for each row
  execute function public.handle_message_update();

create or replace function public.mark_conversation_delivered(
  conv_id uuid,
  delivered_until timestamptz default now()
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  effective_ts timestamptz := least(coalesce(delivered_until, now()), now());
  updated_ts timestamptz;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not public.is_conversation_member(conv_id, caller_id) then
    raise exception 'Access denied to conversation.' using errcode = '42501';
  end if;

  update public.conversation_members
  set last_delivered_at = greatest(coalesce(last_delivered_at, '-infinity'::timestamptz), effective_ts)
  where conversation_id = conv_id
    and user_id = caller_id
  returning last_delivered_at into updated_ts;

  return updated_ts;
end;
$$;

revoke all on function public.mark_conversation_delivered(uuid, timestamptz) from public, anon;
grant execute on function public.mark_conversation_delivered(uuid, timestamptz) to authenticated;

create or replace function public.pin_conversation_message(
  conv_id uuid,
  msg_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not public.is_conversation_member(conv_id, caller_id) then
    raise exception 'Access denied to conversation.' using errcode = '42501';
  end if;

  if msg_id is null then
    update public.conversations
    set
      pinned_message_id = null,
      pinned_at = null,
      pinned_by = null,
      updated_at = now()
    where id = conv_id;
  else
    if not exists (
      select 1
      from public.messages m
      where m.id = msg_id
        and m.conversation_id = conv_id
        and m.deleted_at is null
    ) then
      raise exception 'Message not found in this conversation.' using errcode = 'P0002';
    end if;

    update public.conversations
    set
      pinned_message_id = msg_id,
      pinned_at = now(),
      pinned_by = caller_id,
      updated_at = now()
    where id = conv_id;
  end if;
end;
$$;

revoke all on function public.pin_conversation_message(uuid, uuid) from public, anon;
grant execute on function public.pin_conversation_message(uuid, uuid) to authenticated;

-- Extend sync state RPC with delivery timestamps + mute/pin state (drop+create safely)
drop function if exists public.get_conversation_sync_state();
create or replace function public.get_conversation_sync_state()
returns table (
  conversation_id uuid,
  unread_count integer,
  my_last_read_at timestamptz,
  peer_last_read_at timestamptz,
  peer_last_delivered_at timestamptz,
  is_muted boolean,
  is_pinned boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    cm_self.conversation_id,
    (
      select count(*)::integer
      from public.messages m
      where m.conversation_id = cm_self.conversation_id
        and m.deleted_at is null
        and m.sender_id <> auth.uid()
        and (
          cm_self.last_read_at is null
          or m.created_at > cm_self.last_read_at
        )
    ) as unread_count,
    cm_self.last_read_at as my_last_read_at,
    max(case when cm_other.user_id <> auth.uid() then cm_other.last_read_at end) as peer_last_read_at,
    max(case when cm_other.user_id <> auth.uid() then greatest(coalesce(cm_other.last_delivered_at, cm_other.last_read_at), cm_other.last_read_at) end) as peer_last_delivered_at,
    cm_self.is_muted,
    cm_self.is_pinned
  from public.conversation_members cm_self
  left join public.conversation_members cm_other
    on cm_other.conversation_id = cm_self.conversation_id
  where cm_self.user_id = auth.uid()
  group by cm_self.conversation_id, cm_self.last_read_at, cm_self.is_muted, cm_self.is_pinned;
$$;

revoke all on function public.get_conversation_sync_state() from public, anon;
grant execute on function public.get_conversation_sync_state() to authenticated;

-- 4. User blocking & deleted profiles handling
alter table public.profiles
  add column if not exists deleted_at timestamptz;

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self check (blocker_id <> blocked_id)
);

grant select, insert, delete on public.user_blocks to authenticated;
alter table public.user_blocks enable row level security;

drop policy if exists "user_blocks_select_own" on public.user_blocks;
create policy "user_blocks_select_own"
  on public.user_blocks
  for select
  to authenticated
  using (auth.uid() = blocker_id);

drop policy if exists "user_blocks_insert_own" on public.user_blocks;
create policy "user_blocks_insert_own"
  on public.user_blocks
  for insert
  to authenticated
  with check (auth.uid() = blocker_id and auth.uid() <> blocked_id);

drop policy if exists "user_blocks_delete_own" on public.user_blocks;
create policy "user_blocks_delete_own"
  on public.user_blocks
  for delete
  to authenticated
  using (auth.uid() = blocker_id);

-- Prevent creating direct chats or sending messages when a user block exists
create or replace function public.is_user_blocked_pair(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (
      (auth.uid() is not null and (user_a = auth.uid() or user_b = auth.uid()))
      or current_setting('role', true) = 'service_role'
      or coalesce(auth.role(), '') = 'service_role'
      or session_user in ('postgres', 'supabase_admin')
    )
    and exists (
      select 1
      from public.user_blocks ub
      where (ub.blocker_id = user_a and ub.blocked_id = user_b)
         or (ub.blocker_id = user_b and ub.blocked_id = user_a)
    );
$$;

revoke all on function public.is_user_blocked_pair(uuid, uuid) from public, anon;
grant execute on function public.is_user_blocked_pair(uuid, uuid) to authenticated, service_role;

drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member"
  on public.messages
  for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and public.is_conversation_member(conversation_id, auth.uid())
    and not exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = messages.conversation_id
        and cm.user_id <> auth.uid()
        and public.is_user_blocked_pair(auth.uid(), cm.user_id)
    )
  );

-- 5. Notification preferences, persistent notification feed & Web Push subscriptions
create table if not exists public.user_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  sound_enabled boolean not null default true,
  browser_notifications_enabled boolean not null default false,
  push_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_current_timestamp_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_user_preferences_updated_at on public.user_preferences;
create trigger set_user_preferences_updated_at
  before update on public.user_preferences
  for each row
  execute function public.set_current_timestamp_updated_at();

grant select, insert, update, delete on public.user_preferences to authenticated;
alter table public.user_preferences enable row level security;

drop policy if exists "user_preferences_own" on public.user_preferences;
create policy "user_preferences_own"
  on public.user_preferences
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  type text not null check (type in ('message', 'contact', 'mention', 'reaction', 'system')),
  title text not null check (char_length(title) <= 160),
  body text not null check (char_length(body) <= 500),
  conversation_id uuid references public.conversations (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

grant select, update, delete on public.notifications to authenticated;
alter table public.notifications enable row level security;

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own"
  on public.notifications
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own"
  on public.notifications
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "notifications_delete_own" on public.notifications;
create policy "notifications_delete_own"
  on public.notifications
  for delete
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

grant select, insert, update, delete on public.push_subscriptions to authenticated;
alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_own" on public.push_subscriptions;
create policy "push_subscriptions_own"
  on public.push_subscriptions
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Automatic notification fan-out on incoming messages (respects mute & block)
create or replace function public.notify_on_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sender_name text;
  preview_body text;
begin
  select coalesce(p.display_name, '@' || p.username, 'MUSEY')
  into sender_name
  from public.profiles p
  where p.id = new.sender_id;

  if nullif(trim(coalesce(new.body, '')), '') is not null then
    preview_body := left(trim(new.body), 200);
  elsif new.kind = 'voice' then
    preview_body := '[voice]';
  elsif new.kind = 'media' then
    preview_body := '[media]';
  else
    preview_body := '';
  end if;

  insert into public.notifications (
    user_id,
    actor_id,
    type,
    title,
    body,
    conversation_id,
    message_id
  )
  select
    cm.user_id,
    new.sender_id,
    'message',
    left(sender_name, 160),
    preview_body,
    new.conversation_id,
    new.id
  from public.conversation_members cm
  where cm.conversation_id = new.conversation_id
    and cm.user_id <> new.sender_id
    and cm.is_muted = false
    and not public.is_user_blocked_pair(cm.user_id, new.sender_id);

  return new;
end;
$$;

drop trigger if exists on_message_notify_members on public.messages;
create trigger on_message_notify_members
  after insert on public.messages
  for each row
  execute function public.notify_on_message_insert();

create or replace function public.notify_on_contact_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
  actor_handle text;
begin
  if public.is_user_blocked_pair(new.owner_id, new.contact_user_id) then
    return new;
  end if;

  select display_name, username
  into actor_name, actor_handle
  from public.profiles
  where id = new.owner_id;

  insert into public.notifications (
    user_id,
    actor_id,
    type,
    title,
    body
  )
  values (
    new.contact_user_id,
    new.owner_id,
    'contact',
    left(coalesce(actor_name, '@' || actor_handle, 'MUSEY'), 160),
    '@' || coalesce(actor_handle, 'user')
  );

  return new;
end;
$$;

drop trigger if exists on_contact_notify_peer on public.contacts;
create trigger on_contact_notify_peer
  after insert on public.contacts
  for each row
  execute function public.notify_on_contact_insert();

-- 6. Publish new tables to Supabase Realtime
alter table public.notifications replica identity full;
alter table public.user_blocks replica identity full;
alter table public.user_preferences replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'user_blocks'
  ) then
    alter publication supabase_realtime add table public.user_blocks;
  end if;
end $$;
