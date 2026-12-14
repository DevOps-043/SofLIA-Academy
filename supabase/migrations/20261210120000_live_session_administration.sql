-- Instancia: SOFIA Learning (Academy).
-- Precondiciones: migraciones live, Video SDK, grabaciones, calendario e híbridos vigentes.
-- Impacto: revisión en live_sessions, auditoría administrativa y RPC exclusivos de servicio.
-- Reentrante. Sin backfill de datos académicos ni llamadas remotas.
-- Recuperación: conservar auditoría/revisión al revertir aplicación; revertir ediciones con otra edición auditada.
begin;

alter table public.live_sessions add column if not exists admin_revision integer not null default 0;
create or replace function private.live_session_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.admin_revision := old.admin_revision + 1;
  return new;
end;
$$;
drop trigger if exists live_session_revision on public.live_sessions;
create trigger live_session_revision before update on public.live_sessions
for each row execute function private.live_session_revision();

create table if not exists public.live_session_admin_audit (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  session_id uuid not null references public.live_sessions(id),
  actor_id uuid references public.users(id) on delete set null,
  action text not null check(action in ('reassign','reschedule')),
  previous_instructor_id uuid not null,
  instructor_id uuid not null,
  previous_starts_at timestamptz not null,
  starts_at timestamptz not null,
  time_zone text not null,
  revision integer not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(session_id, revision)
);
create index if not exists live_session_admin_audit_history on public.live_session_admin_audit(session_id,revision desc);
alter table public.live_session_admin_audit enable row level security;
revoke all on public.live_session_admin_audit from public,anon,authenticated,service_role;
grant select,insert on public.live_session_admin_audit to service_role;

create or replace function private.live_session_edit_block(p_session uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select case
    when s.status <> 'scheduled' then 'state'
    when s.video_provider <> 'zoom-video' then 'provider'
    when exists(select 1 from public.instructor_calendar_events e where e.session_id=s.id) then 'calendar'
    when exists(select 1 from public.live_recording_runs r where r.session_id=s.id)
      or exists(select 1 from public.live_attendance a where a.session_id=s.id)
      or exists(select 1 from public.live_messages m where m.session_id=s.id)
      or exists(select 1 from public.live_transcripts t where t.session_id=s.id)
      or exists(select 1 from public.live_activity_responses r join public.live_activities a on a.id=r.activity_id where a.session_id=s.id)
      or exists(select 1 from public.live_studio_state st where st.session_id=s.id and (
        jsonb_array_length(coalesce(st.state->'answers','[]'::jsonb))>0
        or jsonb_array_length(coalesce(st.state->'submissions','[]'::jsonb))>0
        or jsonb_array_length(coalesce(st.state->'reaction_events','[]'::jsonb))>0
        or jsonb_array_length(coalesce(st.state->'messages','[]'::jsonb))>0
        or jsonb_array_length(coalesce(st.state->'members','[]'::jsonb))>0
      )) then 'activity'
    else null end
  from public.live_sessions s where s.id=p_session;
$$;
revoke all on function private.live_session_edit_block(uuid) from public,anon,authenticated;
grant execute on function private.live_session_edit_block(uuid) to service_role;

create or replace function public.live_session_administration(p_org uuid,p_user uuid,p_session uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare s public.live_sessions; result jsonb;
begin
  if not exists(select 1 from public.organization_users m
    join public.users u on u.id=m.user_id and not coalesce(u.is_banned,false)
    join public.organizations o on o.id=m.organization_id and o.is_active
    where m.organization_id=p_org and m.user_id=p_user and m.status='active' and m.role in ('owner','admin'))
    then raise exception 'LIVE_ADMIN_FORBIDDEN'; end if;
  select * into s from public.live_sessions where id=p_session and organization_id=p_org;
  if not found then raise exception 'LIVE_ADMIN_NOT_FOUND'; end if;
  select jsonb_build_object(
    'revision',s.admin_revision,
    'instructor_id',s.instructor_id,
    'starts_at',s.starts_at,
    'duration_minutes',s.duration_minutes,
    'blocked_reason',private.live_session_edit_block(s.id),
    'course_instructor_name',coalesce(cu.display_name,cu.first_name,'Sin instructor'),
    'session_instructor_name',coalesce(su.display_name,su.first_name,'Instructor'),
    'instructors',coalesce((select jsonb_agg(x) from (
      select i.user_id,coalesce(u.display_name,u.first_name,'Instructor') as name
      from public.organization_instructors i
      join public.users u on u.id=i.user_id and not coalesce(u.is_banned,false)
      join public.organization_users m on m.organization_id=i.organization_id and m.user_id=i.user_id and m.status='active'
      where i.organization_id=p_org order by name,i.user_id limit 50 offset greatest(p_offset,0)
    ) x),'[]'::jsonb),
    'instructor_total',(select count(*) from public.organization_instructors i
      join public.users u on u.id=i.user_id and not coalesce(u.is_banned,false)
      join public.organization_users m on m.organization_id=i.organization_id and m.user_id=i.user_id and m.status='active'
      where i.organization_id=p_org),
    'history',coalesce((select jsonb_agg(x) from (
      select a.id,a.actor_id,a.action,a.previous_instructor_id,a.instructor_id,a.previous_starts_at,a.starts_at,a.time_zone,a.revision,a.created_at,
        coalesce(u.display_name,u.first_name,'Administrador') as actor_name,
        coalesce(old_u.display_name,old_u.first_name,'Instructor') as previous_instructor_name,
        coalesce(new_u.display_name,new_u.first_name,'Instructor') as instructor_name
      from public.live_session_admin_audit a left join public.users u on u.id=a.actor_id
      left join public.users old_u on old_u.id=a.previous_instructor_id
      left join public.users new_u on new_u.id=a.instructor_id
      where a.session_id=s.id and a.organization_id=p_org order by a.revision desc limit 20
    ) x),'[]'::jsonb)
  ) into result from public.courses c left join public.users cu on cu.id=c.instructor_id
    left join public.users su on su.id=s.instructor_id where c.id=s.course_id;
  return result;
end;
$$;

create or replace function public.live_edit_session(p_org uuid,p_user uuid,p_session uuid,p_expected integer,p_action text,p_instructor uuid default null,p_starts timestamptz default null,p_zone text default 'UTC')
returns public.live_sessions language plpgsql security invoker set search_path = '' as $$
declare previous public.live_sessions; result public.live_sessions; reason text;
begin
  -- Bloquear las fuentes de autorización evita revocaciones concurrentes durante la escritura.
  perform 1 from public.organization_users m
    join public.users u on u.id=m.user_id and not coalesce(u.is_banned,false)
    join public.organizations o on o.id=m.organization_id and o.is_active
    where m.organization_id=p_org and m.user_id=p_user and m.status='active' and m.role in ('owner','admin')
    for share of m,u,o;
  if not found then raise exception 'LIVE_ADMIN_FORBIDDEN'; end if;
  select * into previous from public.live_sessions where id=p_session and organization_id=p_org for update;
  if not found then raise exception 'LIVE_ADMIN_NOT_FOUND'; end if;
  if p_expected is null or previous.admin_revision<>p_expected then raise exception 'LIVE_ADMIN_CONFLICT'; end if;
  reason := private.live_session_edit_block(previous.id);
  if reason is not null then raise exception 'LIVE_ADMIN_BLOCKED_%',reason; end if;
  if p_action='reassign' and p_instructor is not null and p_starts is null then
    perform 1 from public.organization_instructors i
      join public.organization_users m on m.organization_id=i.organization_id and m.user_id=i.user_id and m.status='active'
      join public.users u on u.id=i.user_id and not coalesce(u.is_banned,false)
      where i.organization_id=p_org and i.user_id=p_instructor for share of i,m,u;
    if not found then raise exception 'LIVE_ADMIN_INSTRUCTOR'; end if;
    if p_instructor=previous.instructor_id then raise exception 'LIVE_ADMIN_UNCHANGED'; end if;
    update public.live_sessions set instructor_id=p_instructor where id=previous.id returning * into result;
  elsif p_action='reschedule' and p_starts is not null and p_instructor is null then
    if not isfinite(p_starts) or p_starts<=clock_timestamp()
      or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_zone) then raise exception 'LIVE_ADMIN_DATE'; end if;
    if p_starts=previous.starts_at then raise exception 'LIVE_ADMIN_UNCHANGED'; end if;
    update public.live_sessions set starts_at=p_starts where id=previous.id returning * into result;
  else raise exception 'LIVE_ADMIN_INPUT'; end if;
  insert into public.live_session_admin_audit(organization_id,session_id,actor_id,action,previous_instructor_id,instructor_id,previous_starts_at,starts_at,time_zone,revision)
  values(p_org,result.id,p_user,p_action,previous.instructor_id,result.instructor_id,previous.starts_at,result.starts_at,
    case when p_action='reschedule' then p_zone else 'UTC' end,result.admin_revision);
  return result;
end;
$$;

-- La reserva de calendario toma el mismo bloqueo y valida la identidad de su instructor.
-- Así una invitación pendiente también impide editar, aunque el proveedor aún no responda.
create or replace function public.live_reserve_session_invitation(p_org uuid,p_user uuid,p_session uuid,p_starts timestamptz,p_provider text)
returns void language plpgsql security invoker set search_path = '' as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id=p_session and organization_id=p_org for update;
  if not found or s.instructor_id<>p_user or s.status<>'scheduled' or s.starts_at<>p_starts
    then raise exception 'LIVE_ADMIN_CONFLICT'; end if;
  perform 1 from public.organization_users m join public.users u on u.id=m.user_id and not coalesce(u.is_banned,false)
    join public.organizations o on o.id=m.organization_id and o.is_active
    where m.organization_id=p_org and m.user_id=p_user and m.status='active'
      and (m.role in ('owner','admin') or exists(select 1 from public.organization_instructors i where i.organization_id=p_org and i.user_id=p_user))
    for share of m,u,o;
  if not found then raise exception 'LIVE_ADMIN_FORBIDDEN'; end if;
  if p_provider not in ('google','microsoft') or p_provider is null then raise exception 'LIVE_ADMIN_INPUT'; end if;
  insert into public.instructor_calendar_events(session_id,provider) values(p_session,p_provider) on conflict(session_id) do nothing;
end;
$$;
revoke all on function public.live_session_administration(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.live_session_administration(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.live_edit_session(uuid,uuid,uuid,integer,text,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.live_edit_session(uuid,uuid,uuid,integer,text,uuid,timestamptz,text) to service_role;
revoke all on function public.live_reserve_session_invitation(uuid,uuid,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.live_reserve_session_invitation(uuid,uuid,uuid,timestamptz,text) to service_role;
commit;
