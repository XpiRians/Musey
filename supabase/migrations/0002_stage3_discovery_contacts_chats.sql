-- ============================================================================
-- MUSEY Migration 0002: Localization, Avatars, Discovery, Contacts & 1:1 Chats
-- Idempotent / repeatable migration building on 0001_profiles_and_auth.sql.
-- ============================================================================

create extension if not exists pg_trgm;

-- 1. Extend profiles with preferred_locale and trigram search index
alter table public.profiles
  add column if not exists preferred_locale text not null default 'en';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_preferred_locale_check'
  ) then
    alter table public.profiles
      add constraint profiles_preferred_locale_check
      check (preferred_locale in ('en', 'ru'));
  end if;
end $$;

create index if not exists profiles_username_lower_trgm_idx
  on public.profiles
  using gin (username_lower gin_trgm_ops);

-- 2. Conversations table (supports direct, group, channel, saved)
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('direct', 'group', 'channel', 'saved')),
  direct_key text unique,
  title text,
  avatar_url text,
  created_by uuid not null references public.profiles (id) on delete cascade,
  last_message_id uuid,
  last_message_preview text,
  last_message_sender_id uuid references public.profiles (id) on delete set null,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_activity_idx
  on public.conversations (last_message_at desc nulls last, updated_at desc);

-- 3. Conversation members table
create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member', 'subscriber')),
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists conversation_members_user_idx
  on public.conversation_members (user_id, conversation_id);

-- 4. Messages table
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'system')),
  body text not null check (char_length(trim(body)) between 1 and 4000),
  client_nonce text,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);

create unique index if not exists messages_sender_nonce_uidx
  on public.messages (conversation_id, sender_id, client_nonce)
  where client_nonce is not null;

create index if not exists messages_conv_created_idx
  on public.messages (conversation_id, created_at desc, id desc);

-- 5. Contacts table
create table if not exists public.contacts (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, contact_user_id),
  constraint contacts_no_self check (owner_id <> contact_user_id)
);

create index if not exists contacts_owner_created_idx
  on public.contacts (owner_id, created_at desc);

-- 6. Keep conversation summary metadata updated on message insert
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

  return new;
end;
$$;

drop trigger if exists on_message_created on public.messages;
create trigger on_message_created
  after insert on public.messages
  for each row
  execute function public.handle_message_insert();

-- 7. Membership & anti-enumeration helper functions (SECURITY DEFINER)
create or replace function public.is_conversation_member(conv_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = conv_id
      and cm.user_id = uid
  );
$$;

revoke all on function public.is_conversation_member(uuid, uuid) from public;
grant execute on function public.is_conversation_member(uuid, uuid) to authenticated;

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
    p.avatar_url,
    p.bio
  from public.profiles p, params
  where auth.uid() is not null
    and char_length(params.q) >= 2
    and p.id <> auth.uid()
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

revoke all on function public.search_users_by_username(text, integer) from public;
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
    p.id,
    p.username,
    p.display_name,
    p.avatar_url,
    p.bio
  from public.profiles p
  where auth.uid() is not null
    and p.id = target_user_id;
$$;

revoke all on function public.get_public_profile(uuid) from public;
grant execute on function public.get_public_profile(uuid) to authenticated;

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
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if target_user_id is null or target_user_id = caller_id then
    raise exception 'Invalid target user for direct conversation.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.profiles where id = target_user_id) then
    raise exception 'Target user not found.' using errcode = 'P0002';
  end if;

  if caller_id::text < target_user_id::text then
    pair_key := caller_id::text || ':' || target_user_id::text;
  else
    pair_key := target_user_id::text || ':' || caller_id::text;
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

revoke all on function public.get_or_create_direct_conversation(uuid) from public;
grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

-- 8. Tightened RLS across profiles, contacts, conversations, members & messages
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, delete on public.contacts to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, update, delete on public.conversation_members to authenticated;
grant select, insert, update, delete on public.messages to authenticated;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_select_contacts_and_peers" on public.profiles;
create policy "profiles_select_contacts_and_peers"
  on public.profiles
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.contacts c
      where c.owner_id = auth.uid()
        and c.contact_user_id = profiles.id
    )
    or exists (
      select 1
      from public.conversation_members cm_self
      join public.conversation_members cm_peer
        on cm_self.conversation_id = cm_peer.conversation_id
      where cm_self.user_id = auth.uid()
        and cm_peer.user_id = profiles.id
    )
  );

alter table public.contacts enable row level security;

drop policy if exists "contacts_select_own" on public.contacts;
create policy "contacts_select_own"
  on public.contacts
  for select
  to authenticated
  using (auth.uid() = owner_id);

drop policy if exists "contacts_insert_own" on public.contacts;
create policy "contacts_insert_own"
  on public.contacts
  for insert
  to authenticated
  with check (
    auth.uid() = owner_id
    and auth.uid() <> contact_user_id
  );

drop policy if exists "contacts_delete_own" on public.contacts;
create policy "contacts_delete_own"
  on public.contacts
  for delete
  to authenticated
  using (auth.uid() = owner_id);

alter table public.conversations enable row level security;

drop policy if exists "conversations_select_member" on public.conversations;
create policy "conversations_select_member"
  on public.conversations
  for select
  to authenticated
  using (public.is_conversation_member(id, auth.uid()));

alter table public.conversation_members enable row level security;

drop policy if exists "conversation_members_select_member" on public.conversation_members;
create policy "conversation_members_select_member"
  on public.conversation_members
  for select
  to authenticated
  using (public.is_conversation_member(conversation_id, auth.uid()));

alter table public.messages enable row level security;

drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member"
  on public.messages
  for select
  to authenticated
  using (public.is_conversation_member(conversation_id, auth.uid()));

drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member"
  on public.messages
  for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and public.is_conversation_member(conversation_id, auth.uid())
  );

drop policy if exists "messages_update_own" on public.messages;
create policy "messages_update_own"
  on public.messages
  for update
  to authenticated
  using (
    auth.uid() = sender_id
    and public.is_conversation_member(conversation_id, auth.uid())
  )
  with check (
    auth.uid() = sender_id
    and public.is_conversation_member(conversation_id, auth.uid())
  );

drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own"
  on public.messages
  for delete
  to authenticated
  using (
    auth.uid() = sender_id
    and public.is_conversation_member(conversation_id, auth.uid())
  );

-- 9. Supabase Storage bucket & RLS for profile avatars
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = true,
  file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'avatars');

drop policy if exists "avatars_insert_own" on storage.objects;
create policy "avatars_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_update_own" on storage.objects;
create policy "avatars_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_delete_own" on storage.objects;
create policy "avatars_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 10. Enable Supabase Realtime on messages and conversations
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;
end $$;
