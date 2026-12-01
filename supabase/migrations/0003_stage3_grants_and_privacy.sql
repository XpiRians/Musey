-- ============================================================================
-- MUSEY Migration 0003: Authenticated Table Grants & Profile Privacy Settings
-- Idempotent migration building on 0001 and 0002 while keeping strict RLS.
-- ============================================================================

-- 1. Explicit table privileges for authenticated role (RLS remains enforced)
grant usage on schema public to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, delete on public.contacts to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, update, delete on public.conversation_members to authenticated;
grant select, insert, update, delete on public.messages to authenticated;

-- 2. Persistent profile privacy settings
alter table public.profiles
  add column if not exists discoverable_by_username boolean not null default true;

alter table public.profiles
  add column if not exists avatar_visibility text not null default 'everyone';

alter table public.profiles
  add column if not exists bio_visibility text not null default 'everyone';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_avatar_visibility_check'
  ) then
    alter table public.profiles
      add constraint profiles_avatar_visibility_check
      check (avatar_visibility in ('everyone', 'contacts', 'nobody'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_bio_visibility_check'
  ) then
    alter table public.profiles
      add constraint profiles_bio_visibility_check
      check (bio_visibility in ('everyone', 'contacts', 'nobody'));
  end if;
end $$;

-- 3. Privacy visibility helper (SECURITY DEFINER, read-only)
create or replace function public.can_view_profile_field(
  profile_owner uuid,
  viewer_id uuid,
  visibility text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    viewer_id is not null
    and (
      profile_owner = viewer_id
      or visibility = 'everyone'
      or (
        visibility = 'contacts'
        and (
          exists (
            select 1
            from public.contacts c
            where c.owner_id = profile_owner
              and c.contact_user_id = viewer_id
          )
          or exists (
            select 1
            from public.conversation_members cm_owner
            join public.conversation_members cm_viewer
              on cm_owner.conversation_id = cm_viewer.conversation_id
            where cm_owner.user_id = profile_owner
              and cm_viewer.user_id = viewer_id
          )
        )
      )
    );
$$;

revoke all on function public.can_view_profile_field(uuid, uuid, text) from public;
grant execute on function public.can_view_profile_field(uuid, uuid, text) to authenticated;

-- 4. Update user discovery & public profile RPCs to enforce privacy settings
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
      when public.can_view_profile_field(p.id, auth.uid(), p.avatar_visibility)
      then p.avatar_url
      else null
    end as avatar_url,
    case
      when public.can_view_profile_field(p.id, auth.uid(), p.bio_visibility)
      then p.bio
      else null
    end as bio
  from public.profiles p, params
  where auth.uid() is not null
    and char_length(params.q) >= 2
    and p.id <> auth.uid()
    and p.discoverable_by_username = true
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
    case
      when public.can_view_profile_field(p.id, auth.uid(), p.avatar_visibility)
      then p.avatar_url
      else null
    end as avatar_url,
    case
      when public.can_view_profile_field(p.id, auth.uid(), p.bio_visibility)
      then p.bio
      else null
    end as bio
  from public.profiles p
  where auth.uid() is not null
    and p.id = target_user_id;
$$;

revoke all on function public.get_public_profile(uuid) from public;
grant execute on function public.get_public_profile(uuid) to authenticated;
