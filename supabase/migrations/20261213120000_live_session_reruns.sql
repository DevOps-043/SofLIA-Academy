-- SofLIA Academy. Requiere 20261005162654_live_learning.
--
-- Historial de reprogramaciones: qué sesión nueva vuelve a dar a cuál y quién la pidió. El
-- administrador puede programar en nombre del autor del curso; la sesión queda a cargo del autor
-- (instructor_id) y aquí se registra a quien la solicitó (requested_by).
--
-- Solo agrega una tabla y una función; no cambia datos ni permisos existentes. Reejecutable.
-- Rollback: drop function if exists public.live_record_session_rerun(uuid,uuid,uuid,uuid);
--           drop table if exists public.live_session_reruns;
begin;

create table if not exists public.live_session_reruns (
  session_id uuid primary key references public.live_sessions(id) on delete cascade,
  source_session_id uuid not null references public.live_sessions(id) on delete cascade,
  requested_by uuid references public.users(id) on delete set null,
  instructor_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (session_id <> source_session_id)
);
-- La ficha de la sesión original lista sus reprogramaciones más recientes.
create index if not exists live_session_reruns_source_idx
  on public.live_session_reruns(source_session_id, created_at desc);
alter table public.live_session_reruns enable row level security;
revoke all on public.live_session_reruns from public, anon, authenticated;
grant select, insert on public.live_session_reruns to service_role;

-- Valida que ambas sesiones sean de la organización y del mismo curso. Idempotente por sesión nueva.
create or replace function public.live_record_session_rerun(p_org uuid,p_actor uuid,p_source uuid,p_session uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_instructor uuid;
begin
  select created.instructor_id into v_instructor
  from public.live_sessions created
  join public.live_sessions source on source.id=p_source and source.organization_id=created.organization_id
    and source.course_id=created.course_id
  where created.id=p_session and created.organization_id=p_org and created.id<>p_source;
  if not found then raise exception 'LIVE_RERUN_INVALID'; end if;
  insert into public.live_session_reruns(session_id,source_session_id,requested_by,instructor_id)
    values(p_session,p_source,p_actor,v_instructor)
  on conflict (session_id) do nothing;
end $$;
revoke all on function public.live_record_session_rerun(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.live_record_session_rerun(uuid,uuid,uuid,uuid) to service_role;

commit;
