-- ============================================================================
-- MUSEY Migration 0007: Extended Profiles, Granular Telegram-Level Privacy,
-- Multi-Photo Avatars, Groups, Granular Admin/Member Permissions, Topics,
-- Channels, Post Views, Linked Discussion Comments, Reactions & Search
-- Idempotent migration building cleanly on 0001–0006.
-- ============================================================================

-- 1. Extended profiles & granular privacy rules + per-user exceptions
alter table public.profiles
  add column if not exists birth_date date;

alter table public.profiles
  add column if not exists birth_date_show_year boolean not null default true;

alter table public.profiles
  add column if not exists show_bio_in_profile boolean not null default true;

alter table public.profiles
  add column if not exists public_fallback_avatar_url text;

alter table public.profiles
  add column if not exists last_seen_at timestamptz not null default now();

alter table public.profiles
  add column if not exists birth_date_visibility text not null default 'contacts';

alter table public.profiles
  add column if not exists last_seen_visibility text not null default 'everyone';

alter table public.profiles
  add column if not exists online_visibility text not null default 'everyone';

alter table public.profiles
  add column if not exists search_visibility text not null default 'everyone';

alter table public.profiles
  add column if not exists first_message_visibility text not null default 'everyone';

alter table public.profiles
  add column if not exists group_invite_visibility text not null default 'everyone';

alter table public.profiles
  add column if not exists shared_groups_visibility text not null default 'everyone';

alter table public.profiles
  add column if not exists profile_posts_visibility text not null default 'everyone';

do $$
declare
  col_name text;
  cname text;
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_birth_date_range_check'
  ) then
    alter table public.profiles
      add constraint profiles_birth_date_range_check
      check (birth_date is null or (birth_date >= date '1900-01-01' and birth_date <= current_date));
  end if;

  foreach col_name in array array[
    'birth_date_visibility',
    'last_seen_visibility',
    'online_visibility',
    'search_visibility',
    'first_message_visibility',
    'group_invite_visibility',
    'shared_groups_visibility',
    'profile_posts_visibility'
  ]
  loop
    cname := 'profiles_' || col_name || '_check';
    if not exists (select 1 from pg_constraint where conname = cname) then
      execute format(
        'alter table public.profiles add constraint %I check (%I in (''everyone'', ''contacts'', ''nobody''))',
        cname,
        col_name
      );
    end if;
  end loop;
end $$;

-- Multi-photo profile gallery (primary photo + optional public fallback photo)
create table if not exists public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  url text not null,
  storage_path text not null,
  is_primary boolean not null default false,
  is_public_fallback boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists profile_photos_user_idx
  on public.profile_photos (user_id, is_primary desc, sort_order asc, created_at desc);

-- Per-user privacy exceptions (always_allow / never_allow)
create table if not exists public.profile_privacy_exceptions (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  setting_key text not null check (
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
      'profile_posts'
    )
  ),
  target_user_id uuid not null references public.profiles (id) on delete cascade,
  rule text not null check (rule in ('always_allow', 'never_allow')),
  created_at timestamptz not null default now(),
  primary key (owner_id, setting_key, target_user_id),
  constraint profile_privacy_exceptions_no_self check (owner_id <> target_user_id)
);

grant select, insert, update, delete on public.profile_privacy_exceptions to authenticated;
alter table public.profile_privacy_exceptions enable row level security;

drop policy if exists "profile_privacy_exceptions_own" on public.profile_privacy_exceptions;
create policy "profile_privacy_exceptions_own"
  on public.profile_privacy_exceptions
  for all
  to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id and auth.uid() <> target_user_id);

-- Canonical server-side privacy rule resolver (handles blocks, exceptions, contacts, base rule)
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

grant select, insert, update, delete on public.profile_photos to authenticated;
alter table public.profile_photos enable row level security;

drop policy if exists "profile_photos_select_policy" on public.profile_photos;
create policy "profile_photos_select_policy"
  on public.profile_photos
  for select
  to authenticated
  using (
    auth.uid() = user_id
    or is_public_fallback = true
    or public.can_access_profile_setting(user_id, auth.uid(), 'avatar')
  );

drop policy if exists "profile_photos_write_own" on public.profile_photos;
create policy "profile_photos_write_own"
  on public.profile_photos
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Seal public.profiles from direct cross-user REST column enumeration (bio, birth_date, last_seen, rules)
drop policy if exists "profiles_select_contacts_and_peers" on public.profiles;

-- Non-PII profile ping table so peers know when to re-fetch visible profile via privacy-enforced RPC
create table if not exists public.profile_update_events (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  updated_at timestamptz not null default now()
);

grant select on public.profile_update_events to authenticated;
alter table public.profile_update_events enable row level security;

drop policy if exists "profile_update_events_select" on public.profile_update_events;
create policy "profile_update_events_select"
  on public.profile_update_events
  for select
  to authenticated
  using (auth.uid() is not null);

create or replace function public.emit_profile_update_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profile_update_events (user_id, updated_at)
  values (new.id, now())
  on conflict (user_id) do update set updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_profile_emit_update_event on public.profiles;
create trigger on_profile_emit_update_event
  after insert or update on public.profiles
  for each row
  execute function public.emit_profile_update_event();

-- Privacy-enforced batch profile lookup & single-user privacy preview RPC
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
  profile_posts_visible boolean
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
    public.can_access_profile_setting(p.id, effective_viewer, 'profile_posts') as profile_posts_visible
  from public.profiles p
  where p.id = any(target_ids);
end;
$$;

revoke all on function public.get_visible_profiles_batch(uuid[], uuid) from public, anon;
grant execute on function public.get_visible_profiles_batch(uuid[], uuid) to authenticated;

-- Update search_users_by_username & get_public_profile to enforce deleted_at, search_visibility, exceptions & fallback avatar
create or replace function public.search_users_by_username(
  search_query text,
  max_results integer default 15
)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  bio text
)
language sql
stable
security definer
set search_path = public
as $$
  with params as (
    select
      lower(regexp_replace(trim(coalesce(search_query, '')), '^@+', '')) as q,
      least(greatest(coalesce(max_results, 15), 1), 20) as lim
  )
  select
    p.id,
    p.username,
    p.display_name,
    case
      when public.can_access_profile_setting(p.id, auth.uid(), 'avatar')
      then p.avatar_url
      else p.public_fallback_avatar_url
    end as avatar_url,
    case
      when public.can_access_profile_setting(p.id, auth.uid(), 'bio')
      then p.bio
      else null
    end as bio
  from public.profiles p, params
  where auth.uid() is not null
    and char_length(params.q) >= 2
    and p.id <> auth.uid()
    and p.deleted_at is null
    and public.can_access_profile_setting(p.id, auth.uid(), 'search')
    and (
      p.username_lower = params.q
      or p.username_lower like params.q || '%'
      or p.username_lower like '%' || params.q || '%'
    )
  order by
    (p.username_lower = params.q) desc,
    (p.username_lower like params.q || '%') desc,
    p.username_lower asc
  limit (select lim from params);
$$;

revoke all on function public.search_users_by_username(text, integer) from public, anon;
grant execute on function public.search_users_by_username(text, integer) to authenticated;

create or replace function public.get_public_profile(target_user_id uuid)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  bio text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    v.id,
    v.username,
    v.display_name,
    v.avatar_url,
    nullif(v.bio, '') as bio
  from public.get_visible_profiles_batch(array[target_user_id], null) v;
$$;

revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated;

create or replace function public.touch_last_seen()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  update public.profiles
  set last_seen_at = now()
  where id = auth.uid();
end;
$$;

revoke all on function public.touch_last_seen() from public, anon;
grant execute on function public.touch_last_seen() to authenticated;

-- 2. Conversations, Groups & Channels schema extensions
alter table public.conversations
  add column if not exists description text not null default '';

alter table public.conversations
  add column if not exists username text;

alter table public.conversations
  add column if not exists username_lower text generated always as (lower(username)) stored;

alter table public.conversations
  add column if not exists is_public boolean not null default false;

alter table public.conversations
  add column if not exists hide_members boolean not null default false;

alter table public.conversations
  add column if not exists topics_enabled boolean not null default false;

alter table public.conversations
  add column if not exists linked_discussion_group_id uuid references public.conversations (id) on delete set null;

alter table public.conversations
  add column if not exists linked_channel_id uuid references public.conversations (id) on delete set null;

alter table public.conversations
  add column if not exists default_member_permissions jsonb not null default '{"canSendMessages":true,"canSendMedia":true,"canSendDocuments":true,"canSendVoice":true,"canAddMembers":true,"canCreateTopics":true,"canPinMessages":false}'::jsonb;

alter table public.conversations
  add column if not exists member_count integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'conversations_username_format'
  ) then
    alter table public.conversations
      add constraint conversations_username_format
      check (username is null or username ~ '^[A-Za-z0-9_]{3,32}$');
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'conversations_description_len'
  ) then
    alter table public.conversations
      add constraint conversations_description_len
      check (char_length(description) <= 500);
  end if;
end $$;

create unique index if not exists conversations_username_lower_uidx
  on public.conversations (username_lower)
  where username_lower is not null;

create index if not exists conversations_public_lookup_idx
  on public.conversations (type, is_public, username_lower)
  where is_public = true;

-- Extend conversation_members with granular admin & restriction metadata
alter table public.conversation_members
  add column if not exists admin_title text;

alter table public.conversation_members
  add column if not exists admin_permissions jsonb not null default '{}'::jsonb;

alter table public.conversation_members
  add column if not exists member_permissions jsonb;

alter table public.conversation_members
  add column if not exists restricted_until timestamptz;

-- Keep cached member_count aligned automatically
create or replace function public.sync_conversation_member_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_conv uuid := coalesce(new.conversation_id, old.conversation_id);
begin
  update public.conversations c
  set member_count = (
    select count(*)::integer
    from public.conversation_members cm
    where cm.conversation_id = target_conv
  )
  where c.id = target_conv;
  return null;
end;
$$;

drop trigger if exists on_conversation_members_count_change on public.conversation_members;
create trigger on_conversation_members_count_change
  after insert or delete on public.conversation_members
  for each row
  execute function public.sync_conversation_member_count();

update public.conversations c
set member_count = (
  select count(*)::integer
  from public.conversation_members cm
  where cm.conversation_id = c.id
)
where member_count = 0;

-- Bans table (prevents banned users from reading or rejoining via public/invite links)
create table if not exists public.conversation_bans (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  banned_by uuid references public.profiles (id) on delete set null,
  reason text,
  created_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- Invite links table
create table if not exists public.conversation_invites (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  code text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  label text,
  expires_at timestamptz,
  max_uses integer check (max_uses is null or max_uses > 0),
  use_count integer not null default 0,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists conversation_invites_conv_idx
  on public.conversation_invites (conversation_id, created_at desc);

-- Group Topics (Forum discussions)
create table if not exists public.conversation_topics (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 100),
  icon_emoji text not null default '💬',
  icon_color text not null default '#4F46E5',
  is_closed boolean not null default false,
  is_pinned boolean not null default false,
  pinned_message_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  last_message_at timestamptz,
  last_message_preview text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversation_topics_conv_idx
  on public.conversation_topics (conversation_id, is_pinned desc, last_message_at desc nulls last, created_at desc);

drop trigger if exists set_conversation_topics_updated_at on public.conversation_topics;
create trigger set_conversation_topics_updated_at
  before update on public.conversation_topics
  for each row
  execute function public.set_current_timestamp_updated_at();

create table if not exists public.topic_member_preferences (
  topic_id uuid not null references public.conversation_topics (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  is_muted boolean not null default false,
  last_read_at timestamptz,
  primary key (topic_id, user_id)
);

-- Extend messages for topics, mentions, channel views, channel author mode, and channel comments threads
alter table public.messages
  add column if not exists topic_id uuid references public.conversation_topics (id) on delete cascade;

alter table public.messages
  add column if not exists mentions jsonb not null default '[]'::jsonb;

alter table public.messages
  add column if not exists views_count integer not null default 0;

alter table public.messages
  add column if not exists author_display_mode text not null default 'user';

alter table public.messages
  add column if not exists linked_channel_message_id uuid references public.messages (id) on delete cascade;

alter table public.messages
  add column if not exists thread_root_message_id uuid references public.messages (id) on delete cascade;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'messages_author_display_mode_check'
  ) then
    alter table public.messages
      add constraint messages_author_display_mode_check
      check (author_display_mode in ('user', 'channel'));
  end if;
end $$;

create index if not exists messages_topic_created_idx
  on public.messages (conversation_id, topic_id, created_at desc, id desc)
  where topic_id is not null;

create index if not exists messages_thread_root_idx
  on public.messages (thread_root_message_id, created_at asc)
  where thread_root_message_id is not null;

create index if not exists messages_body_trgm_idx
  on public.messages
  using gin (body gin_trgm_ops)
  where deleted_at is null and body is not null;

-- Reactions & Channel post view deduplication
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (char_length(trim(emoji)) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create index if not exists message_reactions_msg_idx
  on public.message_reactions (message_id);

create table if not exists public.channel_post_views (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- 3. Permission & Isolation SECURITY DEFINER Helpers
create or replace function public.is_conversation_banned(conv_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select uid is not null and exists (
    select 1
    from public.conversation_bans cb
    where cb.conversation_id = conv_id
      and cb.user_id = uid
  );
$$;

revoke all on function public.is_conversation_banned(uuid, uuid) from public, anon;
grant execute on function public.is_conversation_banned(uuid, uuid) to authenticated, service_role;

create or replace function public.has_conversation_admin_perm(
  conv_id uuid,
  uid uuid,
  perm_key text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select uid is not null and exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = conv_id
      and cm.user_id = uid
      and (
        cm.role = 'owner'
        or (
          cm.role = 'admin'
          and coalesce((cm.admin_permissions ->> perm_key)::boolean, false) = true
        )
      )
  );
$$;

revoke all on function public.has_conversation_admin_perm(uuid, uuid, text) from public, anon;
grant execute on function public.has_conversation_admin_perm(uuid, uuid, text) to authenticated, service_role;

create or replace function public.can_view_conversation_members(conv_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select uid is not null and exists (
    select 1
    from public.conversations c
    join public.conversation_members cm
      on cm.conversation_id = c.id and cm.user_id = uid
    where c.id = conv_id
      and (
        c.type = 'direct'
        or c.hide_members = false
        or cm.role in ('owner', 'admin')
      )
  );
$$;

revoke all on function public.can_view_conversation_members(uuid, uuid) from public, anon;
grant execute on function public.can_view_conversation_members(uuid, uuid) to authenticated, service_role;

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
    return true;
  end if;

  return m_row.role = 'owner';
end;
$$;

revoke all on function public.can_member_post_in_conversation(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.can_member_post_in_conversation(uuid, uuid, text, uuid) to authenticated, service_role;

-- Update message triggers so topic summaries & discussion mirrors remain coherent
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

  if new.topic_id is not null then
    update public.conversation_topics
    set
      last_message_at = new.created_at,
      last_message_preview = preview_text,
      updated_at = now()
    where id = new.topic_id
      and conversation_id = new.conversation_id;
  end if;

  return new;
end;
$$;

create or replace function public.enforce_message_topic_consistency()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c_type text;
begin
  select type into c_type from public.conversations where id = new.conversation_id;
  if c_type = 'channel' then
    new.author_display_mode := 'channel';
  end if;

  if new.topic_id is not null then
    if not exists (
      select 1 from public.conversation_topics ct
      where ct.id = new.topic_id and ct.conversation_id = new.conversation_id
    ) then
      raise exception 'Topic does not belong to target conversation.' using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_messages_before_insert_validate on public.messages;
create trigger on_messages_before_insert_validate
  before insert on public.messages
  for each row
  execute function public.enforce_message_topic_consistency();

-- 4. RLS Policies for conversations, members, bans, invites, topics, messages, reactions, views
drop policy if exists "conversations_select_member" on public.conversations;
create policy "conversations_select_member"
  on public.conversations
  for select
  to authenticated
  using (
    public.is_conversation_member(id, auth.uid())
    or (
      is_public = true
      and type in ('group', 'channel')
      and not public.is_conversation_banned(id, auth.uid())
    )
  );

drop policy if exists "conversation_members_select_member" on public.conversation_members;
create policy "conversation_members_select_member"
  on public.conversation_members
  for select
  to authenticated
  using (
    auth.uid() = user_id
    or public.can_view_conversation_members(conversation_id, auth.uid())
  );

drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member"
  on public.messages
  for select
  to authenticated
  using (
    public.is_conversation_member(conversation_id, auth.uid())
    or exists (
      select 1
      from public.conversations c
      where c.id = messages.conversation_id
        and c.type = 'channel'
        and c.is_public = true
        and not public.is_conversation_banned(c.id, auth.uid())
    )
  );

drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member"
  on public.messages
  for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and public.can_member_post_in_conversation(conversation_id, auth.uid(), kind, topic_id)
  );

drop policy if exists "messages_update_own" on public.messages;
create policy "messages_update_own"
  on public.messages
  for update
  to authenticated
  using (
    public.is_conversation_member(conversation_id, auth.uid())
    and (
      auth.uid() = sender_id
      or public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canDeleteMessages')
      or (
        exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.type = 'channel')
        and public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canEditMessages')
      )
    )
  )
  with check (
    public.is_conversation_member(conversation_id, auth.uid())
    and (
      auth.uid() = sender_id
      or public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canDeleteMessages')
      or (
        exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.type = 'channel')
        and public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canEditMessages')
      )
    )
  );

drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own"
  on public.messages
  for delete
  to authenticated
  using (
    public.is_conversation_member(conversation_id, auth.uid())
    and (
      auth.uid() = sender_id
      or public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canDeleteMessages')
    )
  );

-- Allow viewing attachments in public channels too
drop policy if exists "message_attachments_select_member" on public.message_attachments;
create policy "message_attachments_select_member"
  on public.message_attachments
  for select
  to authenticated
  using (
    public.is_conversation_member(conversation_id, auth.uid())
    or exists (
      select 1
      from public.conversations c
      where c.id = message_attachments.conversation_id
        and c.type = 'channel'
        and c.is_public = true
        and not public.is_conversation_banned(c.id, auth.uid())
    )
  );

grant select, insert, delete on public.conversation_bans to authenticated;
alter table public.conversation_bans enable row level security;

drop policy if exists "conversation_bans_admin_all" on public.conversation_bans;
create policy "conversation_bans_admin_all"
  on public.conversation_bans
  for all
  to authenticated
  using (public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canBanUsers'))
  with check (public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canBanUsers'));

grant select, insert, update, delete on public.conversation_invites to authenticated;
alter table public.conversation_invites enable row level security;

drop policy if exists "conversation_invites_admin_all" on public.conversation_invites;
create policy "conversation_invites_admin_all"
  on public.conversation_invites
  for all
  to authenticated
  using (public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canManageInvites'))
  with check (public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canManageInvites'));

grant select, insert, update, delete on public.conversation_topics to authenticated;
alter table public.conversation_topics enable row level security;

drop policy if exists "conversation_topics_select" on public.conversation_topics;
create policy "conversation_topics_select"
  on public.conversation_topics
  for select
  to authenticated
  using (public.is_conversation_member(conversation_id, auth.uid()));

drop policy if exists "conversation_topics_insert" on public.conversation_topics;
create policy "conversation_topics_insert"
  on public.conversation_topics
  for insert
  to authenticated
  with check (
    public.is_conversation_member(conversation_id, auth.uid())
    and (
      public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canManageTopics')
      or exists (
        select 1
        from public.conversations c
        join public.conversation_members cm on cm.conversation_id = c.id and cm.user_id = auth.uid()
        where c.id = conversation_topics.conversation_id
          and c.type = 'group'
          and c.topics_enabled = true
          and (cm.restricted_until is null or cm.restricted_until <= now())
          and coalesce((coalesce(cm.member_permissions, c.default_member_permissions) ->> 'canCreateTopics')::boolean, true)
      )
    )
  );

drop policy if exists "conversation_topics_update_delete" on public.conversation_topics;
drop policy if exists "conversation_topics_update" on public.conversation_topics;
create policy "conversation_topics_update"
  on public.conversation_topics
  for update
  to authenticated
  using (
    public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canManageTopics')
    or created_by = auth.uid()
  )
  with check (
    public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canManageTopics')
    or created_by = auth.uid()
  );

drop policy if exists "conversation_topics_delete" on public.conversation_topics;
create policy "conversation_topics_delete"
  on public.conversation_topics
  for delete
  to authenticated
  using (public.has_conversation_admin_perm(conversation_id, auth.uid(), 'canManageTopics'));

grant select, insert, update, delete on public.topic_member_preferences to authenticated;
alter table public.topic_member_preferences enable row level security;

drop policy if exists "topic_member_preferences_own" on public.topic_member_preferences;
create policy "topic_member_preferences_own"
  on public.topic_member_preferences
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, delete on public.message_reactions to authenticated;
alter table public.message_reactions enable row level security;

drop policy if exists "message_reactions_select_member" on public.message_reactions;
create policy "message_reactions_select_member"
  on public.message_reactions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.messages m
      where m.id = message_reactions.message_id
        and (
          public.is_conversation_member(m.conversation_id, auth.uid())
          or exists (
            select 1 from public.conversations c
            where c.id = m.conversation_id and c.type = 'channel' and c.is_public = true
          )
        )
    )
  );

drop policy if exists "message_reactions_insert_member" on public.message_reactions;
create policy "message_reactions_insert_member"
  on public.message_reactions
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.messages m
      where m.id = message_reactions.message_id
        and m.deleted_at is null
        and public.is_conversation_member(m.conversation_id, auth.uid())
        and not public.is_conversation_banned(m.conversation_id, auth.uid())
    )
  );

drop policy if exists "message_reactions_delete_own" on public.message_reactions;
create policy "message_reactions_delete_own"
  on public.message_reactions
  for delete
  to authenticated
  using (auth.uid() = user_id);

grant select on public.channel_post_views to authenticated;
alter table public.channel_post_views enable row level security;

drop policy if exists "channel_post_views_own" on public.channel_post_views;
create policy "channel_post_views_own"
  on public.channel_post_views
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Storage RLS extension for group & channel avatars under avatars/conv/<convId>/...
drop policy if exists "avatars_conv_admin_insert" on storage.objects;
create policy "avatars_conv_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = 'conv'
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.has_conversation_admin_perm(((storage.foldername(name))[2])::uuid, auth.uid(), 'canManageAvatar')
  );

drop policy if exists "avatars_conv_admin_delete" on storage.objects;
create policy "avatars_conv_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = 'conv'
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.has_conversation_admin_perm(((storage.foldername(name))[2])::uuid, auth.uid(), 'canManageAvatar')
  );

-- 5. Hardened RPCs for Direct Privacy Check, Group/Channel Creation, Joining, Roles, Invites & Views
create or replace function public.get_or_create_direct_conversation(target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  pair_key text;
  conv_id uuid;
  existing_conv uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if target_user_id is null or target_user_id = caller_id then
    raise exception 'Invalid target user for direct conversation.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.profiles where id = target_user_id and deleted_at is null) then
    raise exception 'Target user not found.' using errcode = 'P0002';
  end if;

  if public.is_user_blocked_pair(caller_id, target_user_id) then
    raise exception 'Messaging is blocked between these accounts.' using errcode = '42501';
  end if;

  if caller_id::text < target_user_id::text then
    pair_key := caller_id::text || ':' || target_user_id::text;
  else
    pair_key := target_user_id::text || ':' || caller_id::text;
  end if;

  select id into existing_conv from public.conversations where direct_key = pair_key;
  if existing_conv is null then
    if not public.can_access_profile_setting(target_user_id, caller_id, 'first_message') then
      raise exception 'This user restricts who can start a direct conversation with them.' using errcode = '42501';
    end if;
  end if;

  insert into public.conversations (type, direct_key, created_by)
  values ('direct', pair_key, caller_id)
  on conflict (direct_key)
  do update set updated_at = public.conversations.updated_at
  returning id into conv_id;

  insert into public.conversation_members (conversation_id, user_id, role)
  values
    (conv_id, caller_id, 'member'),
    (conv_id, target_user_id, 'member')
  on conflict (conversation_id, user_id) do nothing;

  return conv_id;
end;
$$;

revoke all on function public.get_or_create_direct_conversation(uuid) from public, anon;
grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

create or replace function public.create_group_or_channel(
  conv_type text,
  conv_title text,
  conv_description text default '',
  conv_is_public boolean default false,
  conv_username text default null,
  conv_topics_enabled boolean default false,
  conv_hide_members boolean default false,
  initial_member_ids uuid[] default array[]::uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  cleaned_title text := trim(coalesce(conv_title, ''));
  cleaned_desc text := trim(coalesce(conv_description, ''));
  cleaned_username text := nullif(trim(coalesce(conv_username, '')), '');
  new_conv_id uuid;
  member_id uuid;
  member_role text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if conv_type not in ('group', 'channel') then
    raise exception 'Type must be group or channel.' using errcode = '22023';
  end if;

  if char_length(cleaned_title) < 1 or char_length(cleaned_title) > 100 then
    raise exception 'Title must be 1–100 characters.' using errcode = '22023';
  end if;

  if conv_is_public then
    if cleaned_username is null or cleaned_username !~ '^[A-Za-z0-9_]{3,32}$' then
      raise exception 'Public groups and channels require a valid @username.' using errcode = '22023';
    end if;
    if exists (select 1 from public.conversations where username_lower = lower(cleaned_username)) then
      raise exception 'Public @username is already taken.' using errcode = '23505';
    end if;
  else
    cleaned_username := null;
  end if;

  insert into public.conversations (
    type,
    title,
    description,
    is_public,
    username,
    hide_members,
    topics_enabled,
    created_by
  )
  values (
    conv_type,
    cleaned_title,
    left(cleaned_desc, 500),
    conv_is_public,
    cleaned_username,
    conv_hide_members,
    case when conv_type = 'group' then conv_topics_enabled else false end,
    caller_id
  )
  returning id into new_conv_id;

  insert into public.conversation_members (
    conversation_id,
    user_id,
    role,
    admin_permissions
  )
  values (
    new_conv_id,
    caller_id,
    'owner',
    '{"canDeleteMessages":true,"canBanUsers":true,"canRestrictMembers":true,"canInviteUsers":true,"canChangeInfo":true,"canManageAvatar":true,"canPinMessages":true,"canManageTopics":true,"canPromoteAdmins":true,"canManageInvites":true,"canPostMessages":true,"canEditMessages":true}'::jsonb
  );

  if conv_type = 'group' and conv_topics_enabled then
    insert into public.conversation_topics (conversation_id, title, icon_emoji, created_by)
    values (new_conv_id, 'General', '💬', caller_id);
  end if;

  member_role := case when conv_type = 'channel' then 'subscriber' else 'member' end;
  if initial_member_ids is not null then
    foreach member_id in array initial_member_ids
    loop
      if member_id is not null
         and member_id <> caller_id
         and exists (select 1 from public.profiles where id = member_id and deleted_at is null)
         and not public.is_user_blocked_pair(caller_id, member_id)
         and public.can_access_profile_setting(member_id, caller_id, 'group_invite')
      then
        insert into public.conversation_members (conversation_id, user_id, role)
        values (new_conv_id, member_id, member_role)
        on conflict (conversation_id, user_id) do nothing;
      end if;
    end loop;
  end if;

  return new_conv_id;
end;
$$;

revoke all on function public.create_group_or_channel(text, text, text, boolean, text, boolean, boolean, uuid[]) from public, anon;
grant execute on function public.create_group_or_channel(text, text, text, boolean, text, boolean, boolean, uuid[]) to authenticated;

create or replace function public.join_public_conversation(target_conv_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  c_row public.conversations%rowtype;
  join_role text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into c_row
  from public.conversations
  where id = target_conv_id
    and is_public = true
    and type in ('group', 'channel');

  if not found then
    raise exception 'Public group or channel not found.' using errcode = 'P0002';
  end if;

  if public.is_conversation_banned(target_conv_id, caller_id) then
    raise exception 'You are banned from this conversation.' using errcode = '42501';
  end if;

  join_role := case when c_row.type = 'channel' then 'subscriber' else 'member' end;

  insert into public.conversation_members (conversation_id, user_id, role)
  values (target_conv_id, caller_id, join_role)
  on conflict (conversation_id, user_id) do nothing;

  return target_conv_id;
end;
$$;

revoke all on function public.join_public_conversation(uuid) from public, anon;
grant execute on function public.join_public_conversation(uuid) to authenticated;

create or replace function public.join_conversation_by_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  inv_row public.conversation_invites%rowtype;
  c_type text;
  join_role text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into inv_row
  from public.conversation_invites
  where code = trim(invite_code)
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and (max_uses is null or use_count < max_uses)
  for update;

  if not found then
    raise exception 'Invite link is invalid or expired.' using errcode = 'P0002';
  end if;

  if public.is_conversation_banned(inv_row.conversation_id, caller_id) then
    raise exception 'You are banned from this conversation.' using errcode = '42501';
  end if;

  select type into c_type from public.conversations where id = inv_row.conversation_id;
  join_role := case when c_type = 'channel' then 'subscriber' else 'member' end;

  if not exists (
    select 1 from public.conversation_members
    where conversation_id = inv_row.conversation_id and user_id = caller_id
  ) then
    insert into public.conversation_members (conversation_id, user_id, role)
    values (inv_row.conversation_id, caller_id, join_role);

    update public.conversation_invites
    set use_count = use_count + 1
    where id = inv_row.id;
  end if;

  return inv_row.conversation_id;
end;
$$;

revoke all on function public.join_conversation_by_invite(text) from public, anon;
grant execute on function public.join_conversation_by_invite(text) to authenticated;

create or replace function public.leave_conversation(target_conv_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  my_role text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select role into my_role
  from public.conversation_members
  where conversation_id = target_conv_id and user_id = caller_id;

  if not found then
    raise exception 'You are not a member of this conversation.' using errcode = 'P0002';
  end if;

  if my_role = 'owner' then
    raise exception 'Transfer ownership before leaving.' using errcode = '42501';
  end if;

  delete from public.conversation_members
  where conversation_id = target_conv_id and user_id = caller_id;
end;
$$;

revoke all on function public.leave_conversation(uuid) from public, anon;
grant execute on function public.leave_conversation(uuid) to authenticated;

create or replace function public.transfer_conversation_ownership(
  target_conv_id uuid,
  new_owner_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_role text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if new_owner_id is null or new_owner_id = caller_id then
    raise exception 'Invalid new owner ID.' using errcode = '22023';
  end if;

  select role into caller_role
  from public.conversation_members
  where conversation_id = target_conv_id and user_id = caller_id;

  if caller_role <> 'owner' then
    raise exception 'Only the current owner can transfer ownership.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.conversation_members
    where conversation_id = target_conv_id and user_id = new_owner_id
  ) then
    raise exception 'Target user must already be a member.' using errcode = 'P0002';
  end if;

  update public.conversation_members
  set
    role = 'admin',
    admin_permissions = '{"canDeleteMessages":true,"canBanUsers":true,"canRestrictMembers":true,"canInviteUsers":true,"canChangeInfo":true,"canManageAvatar":true,"canPinMessages":true,"canManageTopics":true,"canPromoteAdmins":false,"canManageInvites":true,"canPostMessages":true,"canEditMessages":true}'::jsonb
  where conversation_id = target_conv_id and user_id = caller_id;

  update public.conversation_members
  set
    role = 'owner',
    admin_permissions = '{"canDeleteMessages":true,"canBanUsers":true,"canRestrictMembers":true,"canInviteUsers":true,"canChangeInfo":true,"canManageAvatar":true,"canPinMessages":true,"canManageTopics":true,"canPromoteAdmins":true,"canManageInvites":true,"canPostMessages":true,"canEditMessages":true}'::jsonb
  where conversation_id = target_conv_id and user_id = new_owner_id;
end;
$$;

revoke all on function public.transfer_conversation_ownership(uuid, uuid) from public, anon;
grant execute on function public.transfer_conversation_ownership(uuid, uuid) to authenticated;

create or replace function public.record_channel_post_views(msg_ids uuid[])
returns table (message_id uuid, views_count integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  mid uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if msg_ids is null or array_length(msg_ids, 1) is null then
    return;
  end if;

  foreach mid in array msg_ids
  loop
    if exists (
      select 1
      from public.messages m
      join public.conversations c on c.id = m.conversation_id
      where m.id = mid
        and m.deleted_at is null
        and c.type = 'channel'
        and (
          public.is_conversation_member(c.id, caller_id)
          or (c.is_public = true and not public.is_conversation_banned(c.id, caller_id))
        )
    ) then
      insert into public.channel_post_views (message_id, user_id)
      values (mid, caller_id)
      on conflict (message_id, user_id) do nothing;

      if found then
        update public.messages
        set views_count = views_count + 1
        where id = mid;
      end if;
    end if;
  end loop;

  return query
  select m.id, m.views_count
  from public.messages m
  where m.id = any(msg_ids);
end;
$$;

revoke all on function public.record_channel_post_views(uuid[]) from public, anon;
grant execute on function public.record_channel_post_views(uuid[]) to authenticated;

-- Enforce privacy on notifications too (block check stays intact; add group_invite type)
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (type in ('message', 'contact', 'mention', 'reaction', 'group_invite', 'system'));

-- Prevent direct PostgREST mutations of role/permissions on conversation_members (only trusted SECURITY DEFINER RPCs / service_role)
create or replace function public.guard_conversation_member_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role') then
    if new.role is distinct from old.role
       or new.admin_title is distinct from old.admin_title
       or new.admin_permissions is distinct from old.admin_permissions
       or new.member_permissions is distinct from old.member_permissions
       or new.restricted_until is distinct from old.restricted_until
    then
      raise exception 'Role and permission fields cannot be modified directly.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists on_conversation_members_guard_update on public.conversation_members;
create trigger on_conversation_members_guard_update
  before update on public.conversation_members
  for each row
  execute function public.guard_conversation_member_update();

create or replace function public.invite_conversation_members(
  target_conv_id uuid,
  user_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  c_row public.conversations%rowtype;
  m_row public.conversation_members%rowtype;
  eff_perms jsonb;
  can_add boolean := false;
  target_uid uuid;
  join_role text;
  added_count integer := 0;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into c_row from public.conversations where id = target_conv_id;
  if not found or c_row.type not in ('group', 'channel') then
    raise exception 'Group or channel not found.' using errcode = 'P0002';
  end if;

  select * into m_row
  from public.conversation_members
  where conversation_id = target_conv_id and user_id = caller_id;
  if not found then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  if m_row.role = 'owner' then
    can_add := true;
  elsif m_row.role = 'admin' then
    can_add := coalesce((m_row.admin_permissions ->> 'canInviteUsers')::boolean, false);
  elsif c_row.type = 'group' and m_row.role = 'member' then
    if m_row.restricted_until is null or m_row.restricted_until <= now() then
      eff_perms := coalesce(m_row.member_permissions, c_row.default_member_permissions);
      can_add := coalesce((eff_perms ->> 'canAddMembers')::boolean, true);
    end if;
  end if;

  if not can_add then
    raise exception 'You do not have permission to add users.' using errcode = '42501';
  end if;

  join_role := case when c_row.type = 'channel' then 'subscriber' else 'member' end;

  foreach target_uid in array user_ids
  loop
    if target_uid is not null
       and target_uid <> caller_id
       and exists (select 1 from public.profiles where id = target_uid and deleted_at is null)
       and not public.is_conversation_banned(target_conv_id, target_uid)
       and not public.is_user_blocked_pair(caller_id, target_uid)
       and public.can_access_profile_setting(target_uid, caller_id, 'group_invite')
    then
      insert into public.conversation_members (conversation_id, user_id, role)
      values (target_conv_id, target_uid, join_role)
      on conflict (conversation_id, user_id) do nothing;

      if found then
        added_count := added_count + 1;
        insert into public.notifications (user_id, actor_id, type, title, body, conversation_id)
        values (
          target_uid,
          caller_id,
          'group_invite',
          left(coalesce(c_row.title, 'Musey'), 160),
          left(c_row.description, 500),
          target_conv_id
        );
      end if;
    end if;
  end loop;

  return added_count;
end;
$$;

revoke all on function public.invite_conversation_members(uuid, uuid[]) from public, anon;
grant execute on function public.invite_conversation_members(uuid, uuid[]) to authenticated;

create or replace function public.manage_conversation_member(
  target_conv_id uuid,
  target_user_id uuid,
  next_role text default null,
  next_admin_title text default null,
  next_admin_perms jsonb default null,
  next_member_perms jsonb default null,
  next_restricted_until timestamptz default null,
  clear_restriction boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_row public.conversation_members%rowtype;
  target_row public.conversation_members%rowtype;
  c_type text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if target_user_id = caller_id then
    raise exception 'Cannot modify your own role or restrictions.' using errcode = '42501';
  end if;

  select type into c_type from public.conversations where id = target_conv_id;
  if c_type not in ('group', 'channel') then
    raise exception 'Not a group or channel.' using errcode = '22023';
  end if;

  select * into caller_row
  from public.conversation_members
  where conversation_id = target_conv_id and user_id = caller_id;
  if not found then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  select * into target_row
  from public.conversation_members
  where conversation_id = target_conv_id and user_id = target_user_id;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;

  if target_row.role = 'owner' then
    raise exception 'Cannot modify the conversation owner.' using errcode = '42501';
  end if;

  if next_role is not null then
    if next_role not in ('admin', 'member', 'subscriber') then
      raise exception 'Invalid role.' using errcode = '22023';
    end if;
    if not (
      caller_row.role = 'owner'
      or (caller_row.role = 'admin' and coalesce((caller_row.admin_permissions ->> 'canPromoteAdmins')::boolean, false))
    ) then
      raise exception 'Insufficient permission to change admin roles.' using errcode = '42501';
    end if;
  end if;

  if next_admin_perms is not null or next_admin_title is not null then
    if not (
      caller_row.role = 'owner'
      or (caller_row.role = 'admin' and coalesce((caller_row.admin_permissions ->> 'canPromoteAdmins')::boolean, false))
    ) then
      raise exception 'Insufficient permission to update admin permissions.' using errcode = '42501';
    end if;
  end if;

  if next_member_perms is not null or next_restricted_until is not null or clear_restriction then
    if target_row.role in ('owner', 'admin') and caller_row.role <> 'owner' then
      raise exception 'Only owner can restrict an admin.' using errcode = '42501';
    end if;
    if not (
      caller_row.role = 'owner'
      or (caller_row.role = 'admin' and coalesce((caller_row.admin_permissions ->> 'canRestrictMembers')::boolean, false))
    ) then
      raise exception 'Insufficient permission to restrict members.' using errcode = '42501';
    end if;
  end if;

  update public.conversation_members
  set
    role = coalesce(next_role, role),
    admin_title = case when next_admin_title is not null then left(trim(next_admin_title), 32) else admin_title end,
    admin_permissions = case
      when coalesce(next_role, role) = 'admin' then coalesce(next_admin_perms, admin_permissions)
      when next_role in ('member', 'subscriber') then '{}'::jsonb
      else admin_permissions
    end,
    member_permissions = coalesce(next_member_perms, member_permissions),
    restricted_until = case
      when clear_restriction then null
      when next_restricted_until is not null then next_restricted_until
      else restricted_until
    end
  where conversation_id = target_conv_id and user_id = target_user_id;
end;
$$;

revoke all on function public.manage_conversation_member(uuid, uuid, text, text, jsonb, jsonb, timestamptz, boolean) from public, anon;
grant execute on function public.manage_conversation_member(uuid, uuid, text, text, jsonb, jsonb, timestamptz, boolean) to authenticated;

create or replace function public.remove_or_ban_conversation_member(
  target_conv_id uuid,
  target_user_id uuid,
  ban_user boolean default false,
  ban_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_row public.conversation_members%rowtype;
  target_role text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if target_user_id = caller_id then
    raise exception 'Use leave endpoint to remove yourself.' using errcode = '22023';
  end if;

  select * into caller_row
  from public.conversation_members
  where conversation_id = target_conv_id and user_id = caller_id;
  if not found then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  if not (
    caller_row.role = 'owner'
    or (caller_row.role = 'admin' and coalesce((caller_row.admin_permissions ->> 'canBanUsers')::boolean, false))
  ) then
    raise exception 'Insufficient permission to remove or ban users.' using errcode = '42501';
  end if;

  select role into target_role
  from public.conversation_members
  where conversation_id = target_conv_id and user_id = target_user_id;

  if target_role = 'owner' or (target_role = 'admin' and caller_row.role <> 'owner') then
    raise exception 'Cannot remove this member.' using errcode = '42501';
  end if;

  delete from public.conversation_members
  where conversation_id = target_conv_id and user_id = target_user_id;

  if ban_user then
    insert into public.conversation_bans (conversation_id, user_id, banned_by, reason)
    values (target_conv_id, target_user_id, caller_id, nullif(left(trim(coalesce(ban_reason, '')), 200), ''))
    on conflict (conversation_id, user_id) do update
    set banned_by = caller_id, reason = excluded.reason, created_at = now();
  end if;
end;
$$;

revoke all on function public.remove_or_ban_conversation_member(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.remove_or_ban_conversation_member(uuid, uuid, boolean, text) to authenticated;

create or replace function public.update_conversation_details(
  target_conv_id uuid,
  next_title text default null,
  next_description text default null,
  next_avatar_url text default null,
  clear_avatar boolean default false,
  next_is_public boolean default null,
  next_username text default null,
  next_hide_members boolean default null,
  next_topics_enabled boolean default null,
  next_default_member_perms jsonb default null,
  next_linked_discussion_group_id uuid default null,
  unlink_discussion_group boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  c_row public.conversations%rowtype;
  caller_row public.conversation_members%rowtype;
  resolved_public boolean;
  resolved_username text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into c_row from public.conversations where id = target_conv_id;
  if not found or c_row.type not in ('group', 'channel') then
    raise exception 'Group or channel not found.' using errcode = 'P0002';
  end if;

  select * into caller_row
  from public.conversation_members
  where conversation_id = target_conv_id and user_id = caller_id;
  if not found then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  if next_title is not null or next_description is not null or next_is_public is not null or next_username is not null or next_hide_members is not null or next_default_member_perms is not null or next_linked_discussion_group_id is not null or unlink_discussion_group then
    if not public.has_conversation_admin_perm(target_conv_id, caller_id, 'canChangeInfo') then
      raise exception 'Insufficient permission to change conversation info.' using errcode = '42501';
    end if;
  end if;

  if next_topics_enabled is not null then
    if not public.has_conversation_admin_perm(target_conv_id, caller_id, 'canManageTopics') then
      raise exception 'Insufficient permission to toggle topics.' using errcode = '42501';
    end if;
  end if;

  if next_avatar_url is not null or clear_avatar then
    if not public.has_conversation_admin_perm(target_conv_id, caller_id, 'canManageAvatar') then
      raise exception 'Insufficient permission to manage avatar.' using errcode = '42501';
    end if;
  end if;

  resolved_public := coalesce(next_is_public, c_row.is_public);
  resolved_username := case
    when not resolved_public then null
    when next_username is not null then nullif(trim(next_username), '')
    else c_row.username
  end;

  if resolved_public then
    if resolved_username is null or resolved_username !~ '^[A-Za-z0-9_]{3,32}$' then
      raise exception 'Public groups and channels require a valid @username.' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.conversations
      where username_lower = lower(resolved_username) and id <> target_conv_id
    ) then
      raise exception 'Public @username is already taken.' using errcode = '23505';
    end if;
  end if;

  if next_linked_discussion_group_id is not null then
    if c_row.type <> 'channel' then
      raise exception 'Only channels can link a discussion group.' using errcode = '22023';
    end if;
    if not exists (
      select 1 from public.conversations g
      where g.id = next_linked_discussion_group_id and g.type = 'group'
    ) or not public.has_conversation_admin_perm(next_linked_discussion_group_id, caller_id, 'canChangeInfo') then
      raise exception 'Target discussion group must be a group where you are owner or admin.' using errcode = '42501';
    end if;
  end if;

  if unlink_discussion_group and c_row.linked_discussion_group_id is not null then
    update public.conversations
    set linked_channel_id = null
    where id = c_row.linked_discussion_group_id and linked_channel_id = target_conv_id;
  end if;

  update public.conversations
  set
    title = case when next_title is not null then left(trim(next_title), 100) else title end,
    description = case when next_description is not null then left(trim(next_description), 500) else description end,
    avatar_url = case when clear_avatar then null when next_avatar_url is not null then next_avatar_url else avatar_url end,
    is_public = resolved_public,
    username = resolved_username,
    hide_members = coalesce(next_hide_members, hide_members),
    topics_enabled = case when c_row.type = 'group' then coalesce(next_topics_enabled, topics_enabled) else false end,
    default_member_permissions = coalesce(next_default_member_perms, default_member_permissions),
    linked_discussion_group_id = case
      when unlink_discussion_group then null
      when next_linked_discussion_group_id is not null then next_linked_discussion_group_id
      else linked_discussion_group_id
    end,
    updated_at = now()
  where id = target_conv_id;

  if next_linked_discussion_group_id is not null then
    update public.conversations
    set linked_channel_id = target_conv_id
    where id = next_linked_discussion_group_id;
  end if;
end;
$$;

revoke all on function public.update_conversation_details(uuid, text, text, text, boolean, boolean, text, boolean, boolean, jsonb, uuid, boolean) from public, anon;
grant execute on function public.update_conversation_details(uuid, text, text, text, boolean, boolean, text, boolean, boolean, jsonb, uuid, boolean) to authenticated;

create or replace function public.get_shared_groups(target_user_id uuid)
returns table (
  id uuid,
  title text,
  username text,
  avatar_url text,
  member_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id,
    c.title,
    c.username,
    c.avatar_url,
    c.member_count
  from public.conversations c
  join public.conversation_members cm_me
    on cm_me.conversation_id = c.id and cm_me.user_id = auth.uid()
  join public.conversation_members cm_target
    on cm_target.conversation_id = c.id and cm_target.user_id = target_user_id
  where auth.uid() is not null
    and c.type = 'group'
    and (
      target_user_id = auth.uid()
      or public.can_access_profile_setting(target_user_id, auth.uid(), 'shared_groups')
    )
  order by c.last_message_at desc nulls last, c.updated_at desc;
$$;

revoke all on function public.get_shared_groups(uuid) from public, anon;
grant execute on function public.get_shared_groups(uuid) to authenticated;

create or replace function public.search_public_conversations(
  search_query text,
  max_results integer default 20
)
returns table (
  id uuid,
  type text,
  title text,
  description text,
  username text,
  avatar_url text,
  member_count integer,
  is_member boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with params as (
    select
      lower(regexp_replace(trim(coalesce(search_query, '')), '^@+', '')) as q,
      least(greatest(coalesce(max_results, 20), 1), 30) as lim
  )
  select
    c.id,
    c.type,
    coalesce(c.title, ''),
    c.description,
    c.username,
    c.avatar_url,
    c.member_count,
    public.is_conversation_member(c.id, auth.uid()) as is_member
  from public.conversations c, params
  where auth.uid() is not null
    and c.is_public = true
    and c.type in ('group', 'channel')
    and char_length(params.q) >= 2
    and not public.is_conversation_banned(c.id, auth.uid())
    and (
      (c.username_lower is not null and c.username_lower like '%' || params.q || '%')
      or lower(coalesce(c.title, '')) like '%' || params.q || '%'
    )
  order by
    (c.username_lower = params.q) desc,
    c.member_count desc,
    c.title asc
  limit (select lim from params);
$$;

revoke all on function public.search_public_conversations(text, integer) from public, anon;
grant execute on function public.search_public_conversations(text, integer) to authenticated;

-- 6. Publish Realtime updates safely (never exposing hidden profile PII)
alter table public.profile_update_events replica identity full;
alter table public.message_reactions replica identity full;
alter table public.conversation_topics replica identity full;
alter table public.conversation_bans replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profile_update_events'
  ) then
    alter publication supabase_realtime add table public.profile_update_events;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
  ) then
    alter publication supabase_realtime add table public.message_reactions;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_topics'
  ) then
    alter publication supabase_realtime add table public.conversation_topics;
  end if;
end $$;
