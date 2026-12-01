-- ============================================================================
-- MUSEY Migration 0001: Profiles, Username Uniqueness & Auth Triggers
-- Idempotent / repeatable migration for Supabase PostgreSQL.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Profiles table (never stores email or password hashes)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  username_lower text generated always as (lower(username)) stored,
  display_name text not null,
  avatar_url text,
  bio text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[A-Za-z0-9_]{3,32}$'),
  constraint profiles_display_name_length check (char_length(trim(display_name)) between 1 and 64),
  constraint profiles_bio_length check (char_length(bio) <= 280)
);

-- 2. Indexes & case-insensitive unique username guarantee
create unique index if not exists profiles_username_lower_uidx
  on public.profiles (username_lower);

create index if not exists profiles_updated_at_idx
  on public.profiles (updated_at desc);

-- 3. Immutable id/created_at guard + automatic updated_at maintenance
create or replace function public.handle_profile_update()
returns trigger
language plpgsql
as $$
begin
  new.id := old.id;
  new.created_at := old.created_at;
  new.updated_at := now();
  new.username := trim(new.username);
  new.display_name := trim(new.display_name);
  new.bio := coalesce(trim(new.bio), '');
  return new;
end;
$$;

drop trigger if exists on_profiles_before_update on public.profiles;
create trigger on_profiles_before_update
  before update on public.profiles
  for each row
  execute function public.handle_profile_update();

-- 4. Atomic profile creation trigger on auth.users insert
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_username text;
  raw_display_name text;
begin
  raw_username := trim(coalesce(new.raw_user_meta_data ->> 'username', ''));
  raw_display_name := trim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));

  if raw_username !~ '^[A-Za-z0-9_]{3,32}$' then
    raise exception 'Invalid username format supplied during registration.'
      using errcode = '22023';
  end if;

  if char_length(raw_display_name) < 1 or char_length(raw_display_name) > 64 then
    raise exception 'Display name must be between 1 and 64 characters.'
      using errcode = '22023';
  end if;

  insert into public.profiles (id, username, display_name)
  values (new.id, raw_username, raw_display_name);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- 5. Safe boolean-only username availability RPC (exposes zero PII/emails)
create or replace function public.is_username_available(candidate text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    candidate is not null
    and trim(candidate) ~ '^[A-Za-z0-9_]{3,32}$'
    and lower(trim(candidate)) not in (
      'admin', 'administrator', 'root', 'system', 'support',
      'musey', 'api', 'auth', 'login', 'register', 'settings',
      'null', 'undefined'
    )
    and not exists (
      select 1
      from public.profiles p
      where p.username_lower = lower(trim(candidate))
    );
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- 6. Strict Row Level Security (RLS)
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);
