-- MUSEY Migration 0011: Invite-Code Discovery Lookup & Notification Preferences Extensions

-- 1. Notification preview & incoming call toggles on user_preferences
alter table public.user_preferences
  add column if not exists notification_preview_enabled boolean not null default true,
  add column if not exists call_notifications_enabled boolean not null default true;

-- 2. Normalize leading '@' in join_conversation_by_invite
create or replace function public.join_conversation_by_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  cleaned_code text := regexp_replace(trim(coalesce(invite_code, '')), '^@+', '');
  inv_row public.conversation_invites%rowtype;
  c_type text;
  join_role text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if cleaned_code = '' then
    raise exception 'Invite link is invalid or expired.' using errcode = 'P0002';
  end if;

  select * into inv_row
  from public.conversation_invites
  where code = cleaned_code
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

-- 3. Private group/channel lookup by exact invite code (safe preview, exposes nothing when expired/revoked/banned)
create or replace function public.lookup_conversation_by_invite(invite_code text)
returns table (
  id uuid,
  type text,
  title text,
  description text,
  username text,
  avatar_url text,
  member_count integer,
  is_member boolean,
  invite_valid boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  cleaned_code text := regexp_replace(trim(coalesce(invite_code, '')), '^@+', '');
  inv_row public.conversation_invites%rowtype;
  conv_row public.conversations%rowtype;
  cnt integer := 0;
  member_flag boolean := false;
begin
  if caller_id is null or cleaned_code = '' then
    return;
  end if;

  select * into inv_row
  from public.conversation_invites
  where code = cleaned_code
  limit 1;

  if not found then
    return;
  end if;

  if inv_row.revoked_at is not null
     or (inv_row.expires_at is not null and inv_row.expires_at <= now())
     or (inv_row.max_uses is not null and inv_row.use_count >= inv_row.max_uses)
     or public.is_conversation_banned(inv_row.conversation_id, caller_id) then
    return query
    select
      inv_row.conversation_id,
      'group'::text,
      ''::text,
      ''::text,
      null::text,
      null::text,
      0::integer,
      false,
      false;
    return;
  end if;

  select * into conv_row
  from public.conversations
  where public.conversations.id = inv_row.conversation_id
    and public.conversations.type in ('group', 'channel')
  limit 1;

  if not found then
    return;
  end if;

  select count(*)::integer into cnt
  from public.conversation_members cm
  where cm.conversation_id = conv_row.id;

  select exists(
    select 1
    from public.conversation_members cm
    where cm.conversation_id = conv_row.id
      and cm.user_id = caller_id
  ) into member_flag;

  return query
  select
    conv_row.id,
    conv_row.type,
    conv_row.title,
    coalesce(conv_row.description, ''),
    conv_row.username,
    conv_row.avatar_url,
    cnt,
    member_flag,
    true;
end;
$$;

revoke all on function public.lookup_conversation_by_invite(text) from public, anon;
grant execute on function public.lookup_conversation_by_invite(text) to authenticated;
