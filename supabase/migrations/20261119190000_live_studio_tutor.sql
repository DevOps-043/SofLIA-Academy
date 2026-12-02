-- SOFIA. Requiere el aula, su política de IA y live_studio_revisions.
-- Aditiva y reejecutable. Rollback operativo: desactivar el backend nuevo y conservar los hilos.
begin;
create table if not exists public.live_studio_tutor_turns (
  session_id uuid not null references public.live_studio_state(session_id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  post_id uuid not null,
  attempt_id uuid not null,
  started_at timestamptz not null default now(),
  answer text check (char_length(answer) between 1 and 1800),
  primary key (session_id, user_id, post_id)
);
alter table public.live_studio_tutor_turns enable row level security;
revoke all on public.live_studio_tutor_turns from public, anon, authenticated;
grant select, insert, update, delete on public.live_studio_tutor_turns to service_role;

create or replace function public.live_studio_tutor_turn(
  p_org uuid, p_user uuid, p_session uuid, p_post uuid, p_attempt uuid, p_action text,
  p_policy integer, p_answer text default null, p_sources uuid[] default '{}'
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  capability jsonb;
  persisted public.live_studio_state;
  previous public.live_studio_tutor_turns;
  parent jsonb;
  current_room text;
  parent_room text;
  actor_restriction text;
  source_user uuid;
begin
  if p_action = 'release' then
    delete from public.live_studio_tutor_turns t where t.session_id=p_session and t.user_id=p_user
      and t.post_id=p_post and t.attempt_id=p_attempt and t.answer is null;
    return true;
  end if;
  if p_action not in ('claim', 'complete') or p_action is null then raise exception 'TUTOR_INVALID'; end if;

  -- El mismo bloqueo que usan los comandos y cambios de política del aula.
  perform 1 from public.live_sessions where id=p_session and organization_id=p_org for update;
  capability := public.live_workspace_authorize(p_org,p_user,p_session);
  if exists(select 1 from public.live_sessions where id=p_session and status in ('ended','cancelled')) then
    raise exception 'TUTOR_ROOM_CHANGED';
  end if;
  select * into persisted from public.live_studio_state where session_id=p_session;
  actor_restriction := persisted.state->'moderation'->'restrictions'->>p_user::text;
  if actor_restriction='blocked' or (not (capability->>'can_manage')::boolean
    and (actor_restriction='chat' or (persisted.state->'moderation'->>'locked')::boolean)) then
    raise exception 'LIVE_FORBIDDEN';
  end if;

  select value into parent from jsonb_array_elements(persisted.state->'messages')
    where value->>'id'=p_post::text and value->>'user_id'=p_user::text;
  select value->>'room_id' into current_room from jsonb_array_elements(persisted.state->'members')
    where value->>'user_id'=p_user::text and (value->>'seen_at')::timestamptz > now()-interval '90 seconds';
  parent_room := parent->>'room_id';
  if parent is null or parent_room is distinct from current_room or (parent_room is not null and not exists (
    select 1 from jsonb_array_elements(persisted.state->'rooms') r
      where r->>'id'=parent_room and ((capability->>'can_manage')::boolean or r->'user_ids' ? p_user::text)
  )) then raise exception 'TUTOR_ROOM_CHANGED'; end if;

  perform 1 from public.live_workspace_policies where organization_id=p_org and ai_enabled and version=p_policy for share;
  if not found or cardinality(p_sources)>12 then raise exception 'TUTOR_POLICY_REQUIRED'; end if;
  foreach source_user in array array_prepend(p_user, coalesce(p_sources,'{}')) loop
    perform 1 from public.live_workspace_consents
      where session_id=p_session and user_id=source_user and ai_enabled and policy_version=p_policy for share;
    if not found then raise exception 'TUTOR_POLICY_REQUIRED'; end if;
  end loop;

  if p_action='claim' then
    select * into previous from public.live_studio_tutor_turns
      where session_id=p_session and user_id=p_user and post_id=p_post;
    if previous.answer is not null then return false; end if;
    if exists(select 1 from public.live_studio_tutor_turns
      where session_id=p_session and user_id=p_user and answer is null and started_at > now()-interval '60 seconds'
    ) or exists(select 1 from public.live_studio_tutor_turns
      where session_id=p_session and user_id=p_user and started_at > now()-interval '4 seconds'
    ) then raise exception 'TUTOR_PENDING'; end if;

    delete from public.live_studio_tutor_turns t where t.session_id=p_session and not exists (
      select 1 from jsonb_array_elements(persisted.state->'messages') m
        where m->>'id'=t.post_id::text and m->>'user_id'=t.user_id::text
    );
    insert into public.live_studio_tutor_turns(session_id,user_id,post_id,attempt_id)
      values (p_session,p_user,p_post,p_attempt)
      on conflict(session_id,user_id,post_id) do update set attempt_id=excluded.attempt_id, started_at=now();
    return true;
  end if;

  if p_answer is null or char_length(btrim(p_answer)) not between 1 and 1800 then raise exception 'TUTOR_INVALID'; end if;
  update public.live_studio_tutor_turns set answer=p_answer where session_id=p_session and user_id=p_user
    and post_id=p_post and attempt_id=p_attempt and answer is null and started_at > now()-interval '60 seconds';
  if not found then raise exception 'TUTOR_PENDING'; end if;
  update public.live_studio_state set revision=persisted.revision+1, updated_at=now(),
    state=jsonb_set(persisted.state,'{revision}',to_jsonb(persisted.revision+1)) where session_id=p_session;
  insert into public.live_studio_revisions(session_id,revision) values(p_session,persisted.revision+1)
    on conflict(session_id) do update set revision=excluded.revision, updated_at=now();
  return true;
end $$;
revoke all on function public.live_studio_tutor_turn(uuid,uuid,uuid,uuid,uuid,text,integer,text,uuid[]) from public,anon,authenticated;
grant execute on function public.live_studio_tutor_turn(uuid,uuid,uuid,uuid,uuid,text,integer,text,uuid[]) to service_role;
commit;
