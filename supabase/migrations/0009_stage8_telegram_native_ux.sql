-- ============================================================================
-- MUSEY Migration 0009: Stage 8 — Realtime Message Reactions Completeness
-- Ensures instant INSERT/DELETE delivery across participants via denormalized
-- conversation_id, simplified SELECT RLS, REPLICA IDENTITY FULL, and publication.
-- ============================================================================

-- 1. Denormalize conversation_id on message_reactions so Supabase WALRUS
--    Realtime evaluates SELECT RLS directly without multi-table subqueries.
alter table public.message_reactions
  add column if not exists conversation_id uuid references public.conversations (id) on delete cascade;

update public.message_reactions mr
set conversation_id = m.conversation_id
from public.messages m
where m.id = mr.message_id
  and (mr.conversation_id is null or mr.conversation_id <> m.conversation_id);

create or replace function public.set_reaction_conversation_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_conv_id uuid;
begin
  select m.conversation_id
  into target_conv_id
  from public.messages m
  where m.id = new.message_id;

  if target_conv_id is null then
    raise exception 'Referenced message not found.' using errcode = '23503';
  end if;

  new.conversation_id := target_conv_id;
  return new;
end;
$$;

drop trigger if exists trg_set_reaction_conversation_id on public.message_reactions;
create trigger trg_set_reaction_conversation_id
  before insert or update of message_id on public.message_reactions
  for each row
  execute function public.set_reaction_conversation_id();

create index if not exists message_reactions_conv_msg_idx
  on public.message_reactions (conversation_id, message_id);

-- 2. Simplify SELECT RLS for instant, reliable Realtime WALRUS filtering
drop policy if exists "message_reactions_select_member" on public.message_reactions;
create policy "message_reactions_select_member"
  on public.message_reactions
  for select
  to authenticated
  using (
    public.is_conversation_member(conversation_id, auth.uid())
    or exists (
      select 1
      from public.conversations c
      where c.id = message_reactions.conversation_id
        and c.type = 'channel'
        and c.is_public = true
    )
    or exists (
      select 1
      from public.messages m
      where m.id = message_reactions.message_id
        and public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

-- 3. Ensure REPLICA IDENTITY FULL & supabase_realtime publication membership
alter table public.message_reactions replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'message_reactions'
  ) then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
end $$;
