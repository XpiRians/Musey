-- ============================================================================
-- MUSEY Migration 0008: Stage 7 — Contacts RLS Fix, WebRTC Calls, Video Notes,
-- Profile Customization, Liquid Glass Themes & Chat Wallpapers
-- Idempotent migration building cleanly on 0001–0007 with strict RLS.
-- ============================================================================

-- 1. Contacts RLS & Realtime completeness (fixes upsert/update 42501 when used)
grant select, insert, update, delete on public.contacts to authenticated;

drop policy if exists "contacts_update_own" on public.contacts;
create policy "contacts_update_own"
  on public.contacts
  for update
  to authenticated
  using (auth.uid() = owner_id)
  with check (
    auth.uid() = owner_id
    and auth.uid() <> contact_user_id
  );

alter table public.contacts replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'contacts'
  ) then
    alter publication supabase_realtime add table public.contacts;
  end if;
end $$;

-- 2. Profile header customization & call privacy setting
alter table public.profiles
  add column if not exists profile_theme jsonb not null
  default '{"bannerColor":"indigo-glass","pattern":"sparkles","patternEmoji":"✨","cardStyle":"glass"}'::jsonb;

alter table public.profiles
  add column if not exists call_visibility text not null default 'everyone';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_call_visibility_check'
  ) then
    alter table public.profiles
      add constraint profiles_call_visibility_check
      check (call_visibility in ('everyone', 'contacts', 'nobody'));
  end if;
end $$;

alter table public.profile_privacy_exceptions
  drop constraint if exists profile_privacy_exceptions_setting_key_check;

alter table public.profile_privacy_exceptions
  add constraint profile_privacy_exceptions_setting_key_check
  check (
    setting_key in (
      'avatar',
      'bio',
      'birth_date',
      'last_seen',
      'online',
      'search',
      'first_message',
      'group_invite',
      'shared_groups',
      'profile_posts',
      'calls'
    )
  );

create or replace function public.can_access_profile_setting(
  owner_uuid uuid,
  viewer_uuid uuid,
  setting_key_in text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  p_row public.profiles%rowtype;
  exc_rule text;
  base_rule text;
  caller_trusted boolean;
begin
  if viewer_uuid is null or owner_uuid is null then
    return false;
  end if;

  caller_trusted := (
    auth.uid() = viewer_uuid
    or auth.uid() = owner_uuid
    or current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or session_user in ('postgres', 'supabase_admin')
  );
  if not caller_trusted then
    return false;
  end if;

  select * into p_row
  from public.profiles p
  where p.id = owner_uuid;

  if not found or p_row.deleted_at is not null then
    return false;
  end if;

  if owner_uuid = viewer_uuid then
    return true;
  end if;

  if exists (
    select 1
    from public.user_blocks ub
    where (ub.blocker_id = owner_uuid and ub.blocked_id = viewer_uuid)
       or (ub.blocker_id = viewer_uuid and ub.blocked_id = owner_uuid)
  ) then
    return false;
  end if;

  select e.rule into exc_rule
  from public.profile_privacy_exceptions e
  where e.owner_id = owner_uuid
    and e.setting_key = setting_key_in
    and e.target_user_id = viewer_uuid;

  if exc_rule = 'never_allow' then
    return false;
  end if;

  if exc_rule = 'always_allow' then
    return true;
  end if;

  case setting_key_in
    when 'avatar' then base_rule := p_row.avatar_visibility;
    when 'bio' then
      if not p_row.show_bio_in_profile then
        return false;
      end if;
      base_rule := p_row.bio_visibility;
    when 'birth_date' then base_rule := p_row.birth_date_visibility;
    when 'last_seen' then base_rule := p_row.last_seen_visibility;
    when 'online' then base_rule := p_row.online_visibility;
    when 'search' then
      if not p_row.discoverable_by_username then
        return false;
      end if;
      base_rule := p_row.search_visibility;
    when 'first_message' then base_rule := p_row.first_message_visibility;
    when 'group_invite' then base_rule := p_row.group_invite_visibility;
    when 'shared_groups' then base_rule := p_row.shared_groups_visibility;
    when 'profile_posts' then base_rule := p_row.profile_posts_visibility;
    when 'calls' then base_rule := p_row.call_visibility;
    else base_rule := 'nobody';
  end case;

  if base_rule = 'nobody' then
    return false;
  end if;

  if base_rule = 'everyone' then
    return true;
  end if;

  if base_rule = 'contacts' then
    return exists (
      select 1
      from public.contacts c
      where c.owner_id = owner_uuid
        and c.contact_user_id = viewer_uuid
    );
  end if;

  return false;
end;
$$;

revoke all on function public.can_access_profile_setting(uuid, uuid, text) from public, anon;
grant execute on function public.can_access_profile_setting(uuid, uuid, text) to authenticated, service_role;

drop function if exists public.get_visible_profiles_batch(uuid[], uuid);
create or replace function public.get_visible_profiles_batch(
  target_ids uuid[],
  simulated_viewer_id uuid default null
)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  bio text,
  birth_date text,
  last_seen_at timestamptz,
  online_allowed boolean,
  can_write_first boolean,
  can_invite_to_group boolean,
  can_view_shared_groups boolean,
  profile_posts_visible boolean,
  can_call boolean,
  profile_theme jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  effective_viewer uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if simulated_viewer_id is not null then
    if array_length(target_ids, 1) <> 1 or target_ids[1] <> caller_id then
      raise exception 'Privacy preview can only inspect your own profile.' using errcode = '42501';
    end if;
    effective_viewer := simulated_viewer_id;
  else
    effective_viewer := caller_id;
  end if;

  return query
  select
    p.id,
    case when p.deleted_at is not null then 'deleted_user' else p.username end,
    case when p.deleted_at is not null then 'Deleted User' else p.display_name end,
    case
      when p.deleted_at is not null then null
      when simulated_viewer_id is null and p.id = caller_id then p.avatar_url
      when public.can_access_profile_setting(p.id, effective_viewer, 'avatar') then p.avatar_url
      else p.public_fallback_avatar_url
    end as avatar_url,
    case
      when p.deleted_at is not null then ''
      when simulated_viewer_id is null and p.id = caller_id then p.bio
      when public.can_access_profile_setting(p.id, effective_viewer, 'bio') then p.bio
      else ''
    end as bio,
    case
      when p.deleted_at is not null or p.birth_date is null then null
      when simulated_viewer_id is null and p.id = caller_id then
        case when p.birth_date_show_year then to_char(p.birth_date, 'YYYY-MM-DD') else to_char(p.birth_date, '--MM-DD') end
      when public.can_access_profile_setting(p.id, effective_viewer, 'birth_date') then
        case when p.birth_date_show_year then to_char(p.birth_date, 'YYYY-MM-DD') else to_char(p.birth_date, '--MM-DD') end
      else null
    end as birth_date,
    case
      when p.deleted_at is not null then null
      when simulated_viewer_id is null and p.id = caller_id then p.last_seen_at
      when public.can_access_profile_setting(p.id, effective_viewer, 'last_seen') then p.last_seen_at
      else null
    end as last_seen_at,
    case
      when p.deleted_at is not null then false
      when simulated_viewer_id is null and p.id = caller_id then true
      else public.can_access_profile_setting(p.id, effective_viewer, 'online')
    end as online_allowed,
    public.can_access_profile_setting(p.id, effective_viewer, 'first_message') as can_write_first,
    public.can_access_profile_setting(p.id, effective_viewer, 'group_invite') as can_invite_to_group,
    public.can_access_profile_setting(p.id, effective_viewer, 'shared_groups') as can_view_shared_groups,
    public.can_access_profile_setting(p.id, effective_viewer, 'profile_posts') as profile_posts_visible,
    public.can_access_profile_setting(p.id, effective_viewer, 'calls') as can_call,
    case
      when p.deleted_at is not null then null
      when exists (
        select 1
        from public.user_blocks ub
        where (ub.blocker_id = p.id and ub.blocked_id = effective_viewer)
           or (ub.blocker_id = effective_viewer and ub.blocked_id = p.id)
      ) then null
      else p.profile_theme
    end as profile_theme
  from public.profiles p
  where p.id = any(target_ids);
end;
$$;

revoke all on function public.get_visible_profiles_batch(uuid[], uuid) from public, anon;
grant execute on function public.get_visible_profiles_batch(uuid[], uuid) to authenticated;

-- 3. User Appearance Preferences & Chat Wallpapers Storage Bucket
alter table public.user_preferences
  add column if not exists appearance_settings jsonb not null
  default '{"themePreset":"liquid-dark","accentColor":"#5b7cfa","bubbleStyle":"glass","chatWallpaper":{"type":"gradient","gradientId":"aurora","patternId":"doodles","patternOpacity":0.16,"blurPx":0,"solidColor":"#0d1322","customImageUrl":null}}'::jsonb;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'backgrounds',
  'backgrounds',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "backgrounds_public_read" on storage.objects;
create policy "backgrounds_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'backgrounds');

drop policy if exists "backgrounds_insert_own" on storage.objects;
create policy "backgrounds_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'backgrounds'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "backgrounds_update_own" on storage.objects;
create policy "backgrounds_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'backgrounds'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'backgrounds'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "backgrounds_delete_own" on storage.objects;
create policy "backgrounds_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'backgrounds'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 4. Video Notes ('video_note') & Forwarded Channel/Conversation Source
alter table public.messages
  add column if not exists forwarded_from_conversation_id uuid references public.conversations (id) on delete set null;

alter table public.messages
  drop constraint if exists messages_kind_check;

alter table public.messages
  add constraint messages_kind_check
  check (kind in ('text', 'media', 'voice', 'video_note', 'poll', 'system'));

alter table public.messages
  drop constraint if exists messages_body_check;

alter table public.messages
  add constraint messages_body_check
  check (
    (
      kind in ('media', 'voice', 'video_note')
      and (body is null or char_length(trim(body)) <= 4000)
    )
    or (
      kind not in ('media', 'voice', 'video_note')
      and body is not null
      and char_length(trim(body)) between 1 and 4000
    )
  );

alter table public.message_attachments
  drop constraint if exists message_attachments_kind_check;

alter table public.message_attachments
  add constraint message_attachments_kind_check
  check (kind in ('image', 'video', 'document', 'voice', 'video_note'));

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

  update public.conversation_members
  set last_read_at = greatest(coalesce(last_read_at, '-infinity'::timestamptz), new.created_at)
  where conversation_id = new.conversation_id
    and user_id = new.sender_id;

  return new;
end;
$$;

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
      and m.thread_root_message_id is null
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
      elsif latest_msg.kind = 'video_note' then
        preview_text := '[video_note]';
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

create or replace function public.notify_on_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sender_name text;
  preview_body text;
  conv_type text;
  conv_title text;
begin
  select type, coalesce(title, 'Channel')
  into conv_type, conv_title
  from public.conversations
  where id = new.conversation_id;

  if new.author_display_mode = 'channel' or conv_type = 'channel' then
    sender_name := conv_title;
  else
    select coalesce(p.display_name, '@' || p.username, 'MUSEY')
    into sender_name
    from public.profiles p
    where p.id = new.sender_id;
  end if;

  if nullif(trim(coalesce(new.body, '')), '') is not null then
    preview_body := left(trim(new.body), 200);
  elsif new.kind = 'video_note' then
    preview_body := '[video_note]';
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
    case when new.author_display_mode = 'channel' then null else new.sender_id end,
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

create or replace function public.can_member_post_in_conversation(
  conv_id uuid,
  uid uuid,
  msg_kind text,
  target_topic_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c_row public.conversations%rowtype;
  m_row public.conversation_members%rowtype;
  t_row public.conversation_topics%rowtype;
  eff_perms jsonb;
begin
  if uid is null or conv_id is null then
    return false;
  end if;

  if public.is_conversation_banned(conv_id, uid) then
    return false;
  end if;

  select * into c_row from public.conversations where id = conv_id;
  if not found then
    return false;
  end if;

  select * into m_row
  from public.conversation_members
  where conversation_id = conv_id and user_id = uid;
  if not found then
    return false;
  end if;

  if m_row.restricted_until is not null and m_row.restricted_until > now() then
    return false;
  end if;

  if c_row.type = 'direct' then
    return not exists (
      select 1
      from public.conversation_members peer
      where peer.conversation_id = conv_id
        and peer.user_id <> uid
        and public.is_user_blocked_pair(uid, peer.user_id)
    );
  end if;

  if c_row.type = 'channel' then
    return m_row.role = 'owner'
      or (m_row.role = 'admin' and coalesce((m_row.admin_permissions ->> 'canPostMessages')::boolean, false) = true);
  end if;

  if c_row.type = 'group' then
    if target_topic_id is not null then
      select * into t_row
      from public.conversation_topics
      where id = target_topic_id and conversation_id = conv_id;
      if not found then
        return false;
      end if;
      if t_row.is_closed and not public.has_conversation_admin_perm(conv_id, uid, 'canManageTopics') then
        return false;
      end if;
    end if;

    if m_row.role in ('owner', 'admin') then
      return true;
    end if;

    eff_perms := coalesce(m_row.member_permissions, c_row.default_member_permissions);
    if not coalesce((eff_perms ->> 'canSendMessages')::boolean, true) then
      return false;
    end if;
    if msg_kind = 'voice' and not coalesce((eff_perms ->> 'canSendVoice')::boolean, true) then
      return false;
    end if;
    if msg_kind = 'media' and not coalesce((eff_perms ->> 'canSendMedia')::boolean, true) then
      return false;
    end if;
    if msg_kind = 'video_note' and not (coalesce((eff_perms ->> 'canSendMedia')::boolean, true) and coalesce((eff_perms ->> 'canSendVoice')::boolean, true)) then
      return false;
    end if;
    return true;
  end if;

  return m_row.role = 'owner';
end;
$$;

revoke all on function public.can_member_post_in_conversation(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.can_member_post_in_conversation(uuid, uuid, text, uuid) to authenticated, service_role;

-- 5. WebRTC 1-on-1 Call Sessions & Signaling State
create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations (id) on delete set null,
  caller_id uuid not null references public.profiles (id) on delete cascade,
  callee_id uuid not null references public.profiles (id) on delete cascade,
  has_video boolean not null default false,
  status text not null default 'ringing' check (status in ('ringing', 'active', 'ended', 'declined', 'missed', 'busy')),
  started_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  ended_by uuid references public.profiles (id) on delete set null,
  end_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint call_sessions_no_self check (caller_id <> callee_id)
);

create index if not exists call_sessions_caller_idx
  on public.call_sessions (caller_id, created_at desc);

create index if not exists call_sessions_callee_status_idx
  on public.call_sessions (callee_id, status, created_at desc);

drop trigger if exists set_call_sessions_updated_at on public.call_sessions;
create trigger set_call_sessions_updated_at
  before update on public.call_sessions
  for each row
  execute function public.set_current_timestamp_updated_at();

grant select, insert, update on public.call_sessions to authenticated;
alter table public.call_sessions enable row level security;

drop policy if exists "call_sessions_select_participant" on public.call_sessions;
create policy "call_sessions_select_participant"
  on public.call_sessions
  for select
  to authenticated
  using (auth.uid() = caller_id or auth.uid() = callee_id);

drop policy if exists "call_sessions_insert_caller" on public.call_sessions;
create policy "call_sessions_insert_caller"
  on public.call_sessions
  for insert
  to authenticated
  with check (
    auth.uid() = caller_id
    and auth.uid() <> callee_id
    and not public.is_user_blocked_pair(caller_id, callee_id)
    and public.can_access_profile_setting(callee_id, caller_id, 'calls')
  );

drop policy if exists "call_sessions_update_participant" on public.call_sessions;
create policy "call_sessions_update_participant"
  on public.call_sessions
  for update
  to authenticated
  using (auth.uid() = caller_id or auth.uid() = callee_id)
  with check (auth.uid() = caller_id or auth.uid() = callee_id);

alter table public.call_sessions replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'call_sessions'
  ) then
    alter publication supabase_realtime add table public.call_sessions;
  end if;
end $$;
