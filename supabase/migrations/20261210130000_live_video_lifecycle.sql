-- Instancia: SOFIA Learning. Requiere live Video SDK y organizaciones vigentes.
-- Aditiva/reentrante. Registro privado por instancia; sin backfill ni llamadas remotas.
-- Aplicar antes del endpoint zoom-video. Rollback: retirar consumidor, conservar registro/estados.
begin;
create table if not exists public.live_video_lifecycle (
  session_id uuid not null references public.live_sessions(id),
  provider_instance_id text not null check(length(provider_instance_id) between 1 and 256),
  started_at timestamptz not null,
  ended_at timestamptz,
  received_at timestamptz not null default clock_timestamp(),
  primary key(session_id,provider_instance_id),
  check(ended_at is null or ended_at>=started_at)
);
alter table public.live_video_lifecycle enable row level security;
revoke all on public.live_video_lifecycle from public,anon,authenticated,service_role;
grant select,insert,update on public.live_video_lifecycle to service_role;
create index if not exists live_video_lifecycle_latest on public.live_video_lifecycle(session_id,started_at desc);

create or replace function public.live_apply_video_lifecycle(p_session uuid,p_account text,p_name text,p_instance text,p_start timestamptz,p_end timestamptz default null)
returns text language plpgsql security invoker set search_path = '' as $$
declare s public.live_sessions; latest_start timestamptz; next_status text; previous_start timestamptz;
begin
  select * into s from public.live_sessions where id=p_session for update;
  if not found then raise exception 'LIVE_VIDEO_NOT_FOUND'; end if;
  perform 1 from public.live_video_credentials c join public.organizations o on o.id=s.organization_id and o.is_active
    where c.session_id=s.id and c.account_id=p_account and c.session_name=p_name and s.video_provider='zoom-video'
    for share of c,o;
  if not found then raise exception 'LIVE_VIDEO_FORBIDDEN'; end if;
  if p_instance is null or length(p_instance) not between 1 and 256 or p_start is null or not isfinite(p_start)
    or p_start>clock_timestamp()+interval '5 minutes'
    or (p_end is not null and (not isfinite(p_end) or p_end<p_start or p_end>clock_timestamp()+interval '5 minutes'))
    then raise exception 'LIVE_VIDEO_INPUT'; end if;
  select started_at into previous_start from public.live_video_lifecycle where session_id=s.id and provider_instance_id=p_instance;
  if found and previous_start<>p_start then raise exception 'LIVE_VIDEO_INSTANCE_CONFLICT'; end if;
  insert into public.live_video_lifecycle(session_id,provider_instance_id,started_at,ended_at)
  values(s.id,p_instance,p_start,p_end)
  on conflict(session_id,provider_instance_id) do update
    set ended_at=case when excluded.ended_at is null then live_video_lifecycle.ended_at
      when live_video_lifecycle.ended_at is null then excluded.ended_at
      else greatest(live_video_lifecycle.ended_at,excluded.ended_at) end;
  -- Un inicio tardío no deshace un cierre académico explícito o confirmado.
  if s.status in ('ended','cancelled') then return s.status; end if;
  select max(started_at) into latest_start from public.live_video_lifecycle where session_id=s.id;
  next_status:=case when exists(select 1 from public.live_video_lifecycle where session_id=s.id
    and started_at=latest_start and ended_at is null) then 'live' else 'ended' end;
  if next_status<>s.status then update public.live_sessions set status=next_status where id=s.id; end if;
  return next_status;
end;
$$;
revoke all on function public.live_apply_video_lifecycle(uuid,text,text,text,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.live_apply_video_lifecycle(uuid,text,text,text,timestamptz,timestamptz) to service_role;
commit;
