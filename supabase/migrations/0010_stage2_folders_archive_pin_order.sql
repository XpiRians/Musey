-- ============================================================================
-- MUSEY Migration 0010: Stage 2 — Chat Archive, Pin Order & Custom Folders
-- Backwards-compatible, idempotent migration with strict RLS policies.
-- ============================================================================

-- 1. Archive & custom pin order on conversation_members
alter table public.conversation_members
  add column if not exists is_archived boolean not null default false;

alter table public.conversation_members
  add column if not exists pinned_order integer not null default 0;

create index if not exists conversation_members_user_state_idx
  on public.conversation_members (user_id, is_archived, is_pinned, pinned_order);

-- 2. Extend get_conversation_sync_state() with is_archived and pinned_order
drop function if exists public.get_conversation_sync_state();
create or replace function public.get_conversation_sync_state()
returns table (
  conversation_id uuid,
  unread_count integer,
  my_last_read_at timestamptz,
  peer_last_read_at timestamptz,
  peer_last_delivered_at timestamptz,
  is_muted boolean,
  is_pinned boolean,
  is_archived boolean,
  pinned_order integer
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
    max(
      case
        when cm_other.user_id <> auth.uid() then greatest(
          coalesce(cm_other.last_delivered_at, cm_other.last_read_at),
          cm_other.last_read_at
        )
      end
    ) as peer_last_delivered_at,
    cm_self.is_muted,
    cm_self.is_pinned,
    cm_self.is_archived,
    cm_self.pinned_order
  from public.conversation_members cm_self
  left join public.conversation_members cm_other
    on cm_other.conversation_id = cm_self.conversation_id
  where cm_self.user_id = auth.uid()
  group by
    cm_self.conversation_id,
    cm_self.last_read_at,
    cm_self.is_muted,
    cm_self.is_pinned,
    cm_self.is_archived,
    cm_self.pinned_order;
$$;

revoke all on function public.get_conversation_sync_state() from public, anon;
grant execute on function public.get_conversation_sync_state() to authenticated;

-- 3. Unarchive unmuted chats & restore direct-chat peer membership on new message
create or replace function public.handle_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  trimmed_body text := nullif(trim(coalesce(new.body, '')), '');
  preview_text text;
  conv_type text;
  conv_direct_key text;
  direct_u1 uuid;
  direct_u2 uuid;
  direct_peer_id uuid;
begin
  if trimmed_body is not null then
    preview_text := left(trimmed_body, 140);
  elsif new.kind = 'video_note' then
    preview_text := '[video_note]';
  elsif new.kind = 'voice' then
    preview_text := '[voice]';
  elsif new.kind = 'media' then
    preview_text := '[media]';
  else
    preview_text := '';
  end if;

  if new.thread_root_message_id is null then
    update public.conversations
    set
      last_message_id = new.id,
      last_message_preview = preview_text,
      last_message_sender_id = new.sender_id,
      last_message_at = new.created_at,
      updated_at = now()
    where id = new.conversation_id;
  end if;

  if new.topic_id is not null then
    update public.conversation_topics
    set
      last_message_at = new.created_at,
      last_message_preview = preview_text,
      updated_at = now()
    where id = new.topic_id
      and conversation_id = new.conversation_id;
  end if;

  -- If the peer deleted this 1:1 direct chat via leave_conversation(), an incoming message
  -- from the remaining participant restores membership so the chat returns to their list.
  select c.type, c.direct_key
  into conv_type, conv_direct_key
  from public.conversations c
  where c.id = new.conversation_id;

  if conv_type = 'direct' and conv_direct_key ~ '^[0-9a-fA-F-]{36}:[0-9a-fA-F-]{36}$' then
    direct_u1 := split_part(conv_direct_key, ':', 1)::uuid;
    direct_u2 := split_part(conv_direct_key, ':', 2)::uuid;
    if direct_u1 = new.sender_id then
      direct_peer_id := direct_u2;
    elsif direct_u2 = new.sender_id then
      direct_peer_id := direct_u1;
    end if;

    if direct_peer_id is not null
       and not public.is_user_blocked_pair(new.sender_id, direct_peer_id)
       and exists (
         select 1
         from public.profiles p
         where p.id = direct_peer_id
           and p.deleted_at is null
       )
    then
      insert into public.conversation_members (
        conversation_id,
        user_id,
        role,
        last_read_at
      )
      values (
        new.conversation_id,
        direct_peer_id,
        'member',
        new.created_at - interval '1 millisecond'
      )
      on conflict (conversation_id, user_id) do nothing;
    end if;
  end if;

  update public.conversation_members
  set last_read_at = greatest(coalesce(last_read_at, '-infinity'::timestamptz), new.created_at)
  where conversation_id = new.conversation_id
    and user_id = new.sender_id;

  update public.conversation_members
  set is_archived = false
  where conversation_id = new.conversation_id
    and user_id <> new.sender_id
    and is_archived = true
    and is_muted = false;

  return new;
end;
$$;

-- 4. Allow direct chat participants to delete/leave 1:1 chats & clean up folder items
create or replace function public.leave_conversation(target_conv_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  my_role text;
  conv_type text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select cm.role, c.type
  into my_role, conv_type
  from public.conversation_members cm
  join public.conversations c on c.id = cm.conversation_id
  where cm.conversation_id = target_conv_id
    and cm.user_id = caller_id;

  if not found then
    raise exception 'You are not a member of this conversation.' using errcode = 'P0002';
  end if;

  if conv_type <> 'direct' and my_role = 'owner' then
    raise exception 'Transfer ownership before leaving.' using errcode = '42501';
  end if;

  delete from public.chat_folder_items cfi
  using public.chat_folders cf
  where cfi.folder_id = cf.id
    and cf.user_id = caller_id
    and cfi.conversation_id = target_conv_id;

  delete from public.conversation_members
  where conversation_id = target_conv_id
    and user_id = caller_id;
end;
$$;

revoke all on function public.leave_conversation(uuid) from public, anon;
grant execute on function public.leave_conversation(uuid) to authenticated;

-- 5. Custom Chat Folders & Membership Mapping
create table if not exists public.chat_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 32),
  icon text not null default 'folder' check (char_length(trim(icon)) between 1 and 24),
  sort_order integer not null default 0,
  include_types text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists chat_folders_user_order_idx
  on public.chat_folders (user_id, sort_order, created_at);

drop trigger if exists set_chat_folders_updated_at on public.chat_folders;
create trigger set_chat_folders_updated_at
  before update on public.chat_folders
  for each row
  execute function public.set_current_timestamp_updated_at();

create table if not exists public.chat_folder_items (
  folder_id uuid not null references public.chat_folders (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (folder_id, conversation_id)
);

create index if not exists chat_folder_items_conv_idx
  on public.chat_folder_items (conversation_id);

grant select, insert, update, delete on public.chat_folders to authenticated;
grant select, insert, delete on public.chat_folder_items to authenticated;

alter table public.chat_folders enable row level security;
alter table public.chat_folder_items enable row level security;

drop policy if exists "chat_folders_select_own" on public.chat_folders;
create policy "chat_folders_select_own"
  on public.chat_folders
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "chat_folders_insert_own" on public.chat_folders;
create policy "chat_folders_insert_own"
  on public.chat_folders
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "chat_folders_update_own" on public.chat_folders;
create policy "chat_folders_update_own"
  on public.chat_folders
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "chat_folders_delete_own" on public.chat_folders;
create policy "chat_folders_delete_own"
  on public.chat_folders
  for delete
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "chat_folder_items_select_own" on public.chat_folder_items;
create policy "chat_folder_items_select_own"
  on public.chat_folder_items
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.chat_folders f
      where f.id = chat_folder_items.folder_id
        and f.user_id = auth.uid()
    )
  );

drop policy if exists "chat_folder_items_insert_own" on public.chat_folder_items;
create policy "chat_folder_items_insert_own"
  on public.chat_folder_items
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.chat_folders f
      where f.id = chat_folder_items.folder_id
        and f.user_id = auth.uid()
    )
    and public.is_conversation_member(chat_folder_items.conversation_id, auth.uid())
  );

drop policy if exists "chat_folder_items_delete_own" on public.chat_folder_items;
create policy "chat_folder_items_delete_own"
  on public.chat_folder_items
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.chat_folders f
      where f.id = chat_folder_items.folder_id
        and f.user_id = auth.uid()
    )
  );
