-- Instancia SofLIA Academy. Requiere 20261212183649_live_session_audience.
--
-- Los administradores de la organización gestionan el acceso de cualquier sesión, incluidas
-- las programadas desde Architect, y consultan quién tiene acceso efectivo.
--
-- Compatibilidad: live_read_session_audience y live_save_session_audience conservan firma y
-- forma de respuesta; solo se amplía quién puede llamarlas. Se puede aplicar antes del código.
--
-- Rollback: volver a ejecutar las definiciones de ambas funciones de 20261212183649 y
--   drop function if exists public.live_session_audience_members(uuid,uuid,uuid,text,integer);
--   drop function if exists private.live_audience_manager(uuid,uuid,uuid);
begin;

-- Gestiona el acceso un administrador activo o el instructor habilitado asignado a la sesión.
create or replace function private.live_audience_manager(p_org uuid,p_user uuid,p_session uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.live_sessions s
    join public.organization_users m on m.organization_id=s.organization_id and m.user_id=p_user and m.status='active'
    join public.users u on u.id=m.user_id and u.is_banned is not true
    join public.organizations o on o.id=s.organization_id and o.is_active
    where s.id=p_session and s.organization_id=p_org and (
      m.role in ('owner','admin')
      or (s.instructor_id=p_user and exists (
        select 1 from public.organization_instructors i where i.organization_id=p_org and i.user_id=p_user
      ))
    )
  );
$$;

create or replace function public.live_read_session_audience(p_org uuid,p_user uuid,p_session uuid,p_query text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare s public.live_sessions; a public.live_session_audiences;
begin
  select * into s from public.live_sessions where id=p_session and organization_id=p_org;
  if not found then raise exception 'LIVE_NOT_FOUND'; end if;
  if not private.live_audience_manager(p_org,p_user,p_session) then raise exception 'LIVE_FORBIDDEN'; end if;
  select * into a from public.live_session_audiences where session_id=p_session;

  return (
    with people as (
      select member.user_id as id,
        coalesce(nullif(u.display_name,''),nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username,'Participante') as name,
        concat_ws(' ',u.display_name,u.first_name,u.last_name,u.username,u.email) as search_text
      from public.organization_users member
      join public.users u on u.id=member.user_id and u.is_banned is not true
      where member.organization_id=p_org and member.status='active'
    ), teams as (
      select id,name from public.organization_nodes where organization_id=p_org and type='team'
    ), person_page as (
      select id,name from people where strpos(lower(search_text),lower(trim(p_query)))>0
      order by name,id limit 51 offset greatest(p_offset,0)
    ), team_page as (
      select * from teams where strpos(lower(name),lower(trim(p_query)))>0
      order by name,id limit 51 offset greatest(p_offset,0)
    )
    select jsonb_build_object(
      'mode',coalesce(a.mode,'course'),'revision',coalesce(a.revision,0),
      'closed',s.status in ('ended','cancelled'),
      'user_ids',coalesce(to_jsonb(a.user_ids),'[]'::jsonb),'team_ids',coalesce(to_jsonb(a.team_ids),'[]'::jsonb),
      'users',coalesce((select jsonb_agg(p order by p.name,p.id) from (select * from person_page limit 50) p),'[]'::jsonb),
      'teams',coalesce((select jsonb_agg(t order by t.name,t.id) from (select * from team_page limit 50) t),'[]'::jsonb),
      'selected_users',coalesce((select jsonb_agg(p order by p.name,p.id) from (select id,name from people where id=any(a.user_ids)) p),'[]'::jsonb),
      'selected_teams',coalesce((select jsonb_agg(t order by t.name,t.id) from teams t where t.id=any(a.team_ids)),'[]'::jsonb),
      'has_more',(select count(*)>50 from person_page) or (select count(*)>50 from team_page)
    )
  );
end $$;

create or replace function public.live_save_session_audience(p_org uuid,p_user uuid,p_session uuid,p_revision integer,p_mode text,p_users uuid[],p_teams uuid[])
returns integer language plpgsql security invoker set search_path = '' as $$
declare s public.live_sessions; a public.live_session_audiences;
begin
  select * into s from public.live_sessions where id=p_session and organization_id=p_org for update;
  if not found then raise exception 'LIVE_NOT_FOUND'; end if;
  if not private.live_audience_manager(p_org,p_user,p_session) then raise exception 'LIVE_FORBIDDEN'; end if;
  if s.status not in ('scheduled','live') then raise exception 'AUDIENCE_CLOSED'; end if;
  select * into a from public.live_session_audiences where session_id=p_session;
  if p_revision is distinct from coalesce(a.revision,0) then raise exception 'AUDIENCE_CONFLICT'; end if;

  if p_mode is null or p_mode not in ('course','organization','selected') or p_users is null or p_teams is null
    or cardinality(p_users)>500 or cardinality(p_teams)>100
    or (p_mode<>'selected' and (cardinality(p_users)>0 or cardinality(p_teams)>0))
    or cardinality(p_users) <> (
      select count(*) from public.organization_users member
      join public.users u on u.id=member.user_id and u.is_banned is not true
      where member.organization_id=p_org and member.status='active' and member.user_id=any(p_users)
    )
    or cardinality(p_teams) <> (
      select count(*) from public.organization_nodes team
      where team.organization_id=p_org and team.type='team' and team.id=any(p_teams)
    ) then
    raise exception 'AUDIENCE_INVALID';
  end if;
  if (a.mode,a.user_ids,a.team_ids) is not distinct from (p_mode,p_users,p_teams) then return a.revision; end if;

  insert into public.live_session_audiences(session_id,mode,user_ids,team_ids,revision,updated_by)
    values(p_session,p_mode,p_users,p_teams,p_revision+1,p_user)
  on conflict (session_id) do update set mode=excluded.mode,user_ids=excluded.user_ids,
    team_ids=excluded.team_ids,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=now();
  return p_revision+1;
end $$;

-- Acceso efectivo guardado: reutiliza live_audience_allows para coincidir con el control real
-- de ingreso. Excluye al instructor de la sesión, que entra como anfitrión. Solo nombres: el
-- correo sirve para buscar, pero no se devuelve.
create or replace function public.live_session_audience_members(p_org uuid,p_user uuid,p_session uuid,p_query text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id=p_session and organization_id=p_org;
  if not found then raise exception 'LIVE_NOT_FOUND'; end if;
  if not private.live_audience_manager(p_org,p_user,p_session) then raise exception 'LIVE_FORBIDDEN'; end if;

  return (
    with people as (
      select member.user_id as id,
        coalesce(nullif(u.display_name,''),nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username,'Participante') as name,
        concat_ws(' ',u.display_name,u.first_name,u.last_name,u.username,u.email) as search_text
      from public.organization_users member
      join public.users u on u.id=member.user_id and u.is_banned is not true
      where member.organization_id=p_org and member.status='active' and member.user_id is distinct from s.instructor_id
    ), allowed as (
      select id,name,search_text from people where private.live_audience_allows(p_org,s.course_id,s.id,id)
    ), matching as (
      select id,name from allowed where strpos(lower(search_text),lower(trim(coalesce(p_query,''))))>0
    ), member_page as (
      select id,name from matching order by name,id limit 51 offset greatest(p_offset,0)
    )
    select jsonb_build_object(
      'total',(select count(*) from allowed),
      'matching',(select count(*) from matching),
      'members',coalesce((select jsonb_agg(p order by p.name,p.id) from (select * from member_page order by name,id limit 50) p),'[]'::jsonb),
      'has_more',(select count(*)>50 from member_page),
      'course_total',(select count(*) from people where exists (
        select 1 from public.organization_course_assignments assigned
        where assigned.organization_id=p_org and assigned.course_id=s.course_id
          and assigned.user_id=people.id and assigned.status is distinct from 'cancelled'
      )),
      'organization_total',(select count(*) from people)
    )
  );
end $$;

revoke all on function private.live_audience_manager(uuid,uuid,uuid),
  public.live_read_session_audience(uuid,uuid,uuid,text,integer),
  public.live_save_session_audience(uuid,uuid,uuid,integer,text,uuid[],uuid[]),
  public.live_session_audience_members(uuid,uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function private.live_audience_manager(uuid,uuid,uuid),
  public.live_read_session_audience(uuid,uuid,uuid,text,integer),
  public.live_save_session_audience(uuid,uuid,uuid,integer,text,uuid[],uuid[]),
  public.live_session_audience_members(uuid,uuid,uuid,text,integer) to service_role;

commit;
