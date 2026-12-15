-- SOFIA Learning. Requiere live_recordings y estudio. Sin ampliar permisos de tablas.
-- Para revertir, retirar la interfaz y revocar estas RPC. Conservar archivos e historial.
begin;
alter table public.live_recording_runs add column if not exists dashboard_revision bigint;
create index if not exists live_recording_dashboard_recent
 on public.live_recording_runs(created_at desc,id)
 where published and status='ready' and dashboard_revision=publication_revision;

-- El permiso ampliado pertenece solo a la revisión confirmada.
create or replace function public.live_recording_share(p_org uuid,p_user uuid,p_run uuid,p_revision bigint,p_reviewed boolean)
returns bigint language plpgsql security invoker set search_path='' as $$
declare rev bigint; sid uuid;
begin
 if p_revision is null or p_reviewed is not true then raise exception 'LIVE_FORBIDDEN'; end if;
 rev:=public.live_recording_publish(p_org,p_user,p_run,p_revision,true,true);
 update public.live_recording_runs set dashboard_revision=rev where id=p_run returning session_id into sid;
 insert into public.live_recording_audit(session_id,actor_id,action,revision)
 values(sid,p_user,'publicar_organizacion',rev);
 return rev;
end $$;

create or replace function public.live_recording_dashboard(p_org uuid,p_user uuid,p_run uuid default null,p_offset integer default 0)
returns table(run_id uuid,session_id uuid,title text,starts_at timestamptz,duration_seconds numeric)
language sql stable security invoker set search_path='' as $$
 select r.id,s.id,s.title::text,coalesce(r.starts_at,s.starts_at),f.duration
 from public.live_recording_runs r
 join public.live_sessions s on s.id=r.session_id and s.organization_id=p_org and s.status='ended'
 join public.live_recording_policies p on p.organization_id=p_org and p.replay_enabled
 join public.organizations o on o.id=p_org and o.is_active
 join lateral (
   select sum(duration_seconds) duration from public.live_recording_files
   where run_id=r.id having count(*) between 1 and 100 and bool_and(status='stored')
 ) f on true
 where r.status='ready' and r.published and r.dashboard_revision=r.publication_revision
 and (p_run is null or p_run=r.id)
 and exists(select 1 from public.organization_users m join public.users u on u.id=m.user_id
   where m.organization_id=p_org and m.user_id=p_user and m.status='active' and u.is_banned is not true)
 and not exists(select 1 from public.live_studio_state st where st.session_id=s.id
   and st.state->'moderation'->'restrictions'->>p_user::text='blocked')
 order by r.created_at desc,r.id limit 7 offset greatest(p_offset,0)
$$;
revoke all on function public.live_recording_share(uuid,uuid,uuid,bigint,boolean), public.live_recording_dashboard(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.live_recording_share(uuid,uuid,uuid,bigint,boolean), public.live_recording_dashboard(uuid,uuid,uuid,integer) to service_role;
commit;
