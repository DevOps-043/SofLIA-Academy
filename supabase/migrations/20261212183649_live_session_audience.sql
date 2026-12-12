-- Instancia SOFIA Learning. Requiere In Live y estructura organizacional.
-- Sin filas nuevas, las sesiones conservan la audiencia del curso.
begin;

create table if not exists public.live_session_audiences (
  session_id uuid primary key references public.live_sessions(id) on delete cascade,
  mode text not null check (mode in ('course','organization','selected')),
  user_ids uuid[] not null default '{}',
  team_ids uuid[] not null default '{}',
  revision integer not null check (revision > 0),
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (cardinality(user_ids) <= 500 and cardinality(team_ids) <= 100),
  check (mode = 'selected' or (cardinality(user_ids) = 0 and cardinality(team_ids) = 0))
);
alter table public.live_session_audiences enable row level security;
revoke all on public.live_session_audiences from public, anon, authenticated;
grant select, insert, update on public.live_session_audiences to service_role;

-- El llamador comprueba la membresía activa. Cada equipo se resuelve en su organización.
create or replace function private.live_audience_allows(p_org uuid,p_course uuid,p_session uuid,p_user uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case coalesce(a.mode, 'course')
    when 'organization' then true
    when 'selected' then p_user = any(a.user_ids) or exists (
      select 1 from public.organization_node_users member
      join public.organization_nodes team on team.id = member.node_id
      where member.user_id = p_user and team.organization_id = p_org
        and team.type = 'team' and team.id = any(a.team_ids)
    )
    else exists (
      select 1 from public.organization_course_assignments assigned
      where assigned.organization_id = p_org and assigned.course_id = p_course
        and assigned.user_id = p_user and assigned.status is distinct from 'cancelled'
    )
  end
  from (select 1) seed left join public.live_session_audiences a on a.session_id = p_session;
$$;

create or replace function public.live_participant_allowed(p_org uuid,p_session uuid,p_user uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.live_sessions s
    join public.organization_users member on member.organization_id=s.organization_id and member.user_id=p_user and member.status='active'
    join public.organizations org on org.id=s.organization_id and org.is_active
    join public.users actor on actor.id=p_user and actor.is_banned is not true
    where s.id=p_session and s.organization_id=p_org
      and private.live_audience_allows(s.organization_id,s.course_id,s.id,p_user)
  );
$$;

create or replace function public.live_read_session_audience(p_org uuid,p_user uuid,p_session uuid,p_query text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare s public.live_sessions; a public.live_session_audiences;
begin
  select * into s from public.live_sessions where id=p_session and organization_id=p_org;
  if not found then raise exception 'LIVE_NOT_FOUND'; end if;
  if s.instructor_id is distinct from p_user or not (public.live_workspace_authorize(p_org,p_user,p_session)->>'can_manage')::boolean then
    raise exception 'LIVE_FORBIDDEN';
  end if;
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
  if s.instructor_id is distinct from p_user or not (public.live_workspace_authorize(p_org,p_user,p_session)->>'can_manage')::boolean then
    raise exception 'LIVE_FORBIDDEN';
  end if;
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

revoke all on function private.live_audience_allows(uuid,uuid,uuid,uuid),
  public.live_participant_allowed(uuid,uuid,uuid),public.live_read_session_audience(uuid,uuid,uuid,text,integer),
  public.live_save_session_audience(uuid,uuid,uuid,integer,text,uuid[],uuid[]) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.live_audience_allows(uuid,uuid,uuid,uuid),
  public.live_participant_allowed(uuid,uuid,uuid),public.live_read_session_audience(uuid,uuid,uuid,text,integer),
  public.live_save_session_audience(uuid,uuid,uuid,integer,text,uuid[],uuid[]) to service_role;

create or replace function public.live_workspace_authorize(p_org uuid,p_user uuid,p_session uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare s public.live_sessions; is_admin boolean; can_manage boolean;
begin
  select ls.* into s from public.live_sessions ls where ls.id=p_session and ls.organization_id=p_org;
  if not found then raise exception 'LIVE_NOT_FOUND'; end if;
  select m.role in ('owner','admin') into is_admin from public.organization_users m
    join public.users u on u.id=m.user_id and not coalesce(u.is_banned,false)
    join public.organizations o on o.id=m.organization_id and o.is_active
    where m.organization_id=p_org and m.user_id=p_user and m.status='active';
  if is_admin is null then raise exception 'LIVE_FORBIDDEN'; end if;
  can_manage := s.instructor_id=p_user and (is_admin or exists(select 1 from public.organization_instructors where organization_id=p_org and user_id=p_user));
  if not can_manage and not private.live_audience_allows(p_org,s.course_id,p_session,p_user) then
    raise exception 'LIVE_FORBIDDEN';
  end if;
  return jsonb_build_object('can_manage',can_manage,'is_admin',is_admin);
end $$;

create or replace function private.can_read_live_session(p_session_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and exists (
   select 1 from public.live_sessions s
   join public.organization_users m on m.organization_id = s.organization_id
     and m.user_id = auth.uid() and m.status = 'active'
   join public.users u on u.id = m.user_id and coalesce(u.is_banned, false) = false
   join public.organizations o on o.id=s.organization_id and o.is_active
   where s.id = p_session_id and (
     (s.instructor_id = auth.uid() and (m.role in ('owner','admin') or exists (
       select 1 from public.organization_instructors i
       where i.organization_id = s.organization_id and i.user_id = auth.uid())))
     or private.live_audience_allows(s.organization_id,s.course_id,s.id,auth.uid())
   )
 );
$$;

create or replace function public.live_catalog(p_org uuid,p_user uuid,p_teaching boolean,p_instructor uuid default null,p_offset integer default 0,p_limit integer default 20,p_course_offset integer default 0,p_instructor_offset integer default 0,p_period text default 'all')
returns jsonb language sql stable security invoker set search_path = '' as $$
 with membership as (
   select role in ('owner','admin') as admin from public.organization_users
   where organization_id=p_org and user_id=p_user and status='active'
      and exists(select 1 from public.organizations where id=p_org and is_active)
      and exists(select 1 from public.users where id=p_user and is_banned is not true)
 ), capability as (
   select admin, admin or exists(select 1 from public.organization_instructors where organization_id=p_org and user_id=p_user) as teach from membership
 ), visible_sessions as (
   select s.* from public.live_sessions s cross join capability c
   where s.organization_id=p_org and not exists (
     select 1 from public.courses owner_course where owner_course.id=s.course_id
       and owner_course.hybrid_organization_id is not null and owner_course.hybrid_organization_id<>p_org
   ) and (
     p_period='all'
     -- Una clase en vivo puede exceder la duración prevista; solo Learning la cierra.
     or (p_period='upcoming' and (
       s.status='live'
       or (s.status='scheduled' and s.starts_at + s.duration_minutes * interval '1 minute' > now())
     ))
     or (p_period='past' and (
       s.status in ('ended','cancelled')
       or (s.status='scheduled' and s.starts_at + s.duration_minutes * interval '1 minute' <= now())
     ))
   ) and (
     (p_teaching and c.teach and ((c.admin and (p_instructor is null or s.instructor_id=p_instructor)) or (not c.admin and s.instructor_id=p_user)))
     or (not p_teaching and private.live_audience_allows(s.organization_id,s.course_id,s.id,p_user))
   )
 ), visible_courses as (
   select c.id,c.title,c.instructor_id from public.courses c cross join capability cap
   where (c.hybrid_organization_id is null or c.hybrid_organization_id=p_org)
   and ((p_teaching and cap.teach and (
     (not cap.admin and c.instructor_id=p_user) or (cap.admin and (p_instructor is null or c.instructor_id=p_instructor) and (
       exists(select 1 from public.organization_users m where m.organization_id=p_org and m.user_id=c.instructor_id and m.status='active')
       or exists(select 1 from public.organization_course_assignments a where coalesce(a.status,'assigned') <> 'cancelled' and a.organization_id=p_org and a.course_id=c.id)
     ))
   )) or (not p_teaching and exists(select 1 from public.organization_course_assignments a where coalesce(a.status,'assigned') <> 'cancelled' and a.organization_id=p_org and a.course_id=c.id and a.user_id=p_user) or (not p_teaching and exists(select 1 from visible_sessions s where s.course_id=c.id))))
 ), visible_instructors as (
   select i.user_id,i.zoom_user_id,coalesce(u.display_name,u.first_name,'Instructor') as name
   from public.organization_instructors i join public.users u on u.id=i.user_id
   join public.organization_users m on m.user_id=i.user_id and m.organization_id=i.organization_id and m.status='active'
   where i.organization_id=p_org and not coalesce(u.is_banned,false) and exists(select 1 from capability where admin)
 ), course_assignments as (
   select a.* from public.organization_course_assignments a where coalesce(a.status,'assigned') <> 'cancelled' and a.organization_id=p_org and p_teaching and exists(select 1 from visible_courses c where c.id=a.course_id)
 )
 select jsonb_build_object(
   'sessions',coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('course_instructor_name',(select coalesce(u.display_name,u.first_name,'Sin instructor') from public.courses c left join public.users u on u.id=c.instructor_id where c.id=s.course_id),'session_instructor_name',(select coalesce(u.display_name,u.first_name,'Instructor') from public.users u where u.id=s.instructor_id))) from (select * from visible_sessions order by case when p_period='upcoming' then starts_at end asc, case when p_period<>'upcoming' then starts_at end desc,id limit least(greatest(p_limit,1),50) offset greatest(p_offset,0)) s),'[]'::jsonb),
   'courses',coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('instructor_name',(select coalesce(u.display_name,u.first_name,'Sin instructor') from public.users u where u.id=c.instructor_id))) from (select * from visible_courses order by title,id limit 50 offset greatest(p_course_offset,0)) c),'[]'::jsonb),
   'instructors',coalesce((select jsonb_agg(i) from (select * from visible_instructors order by name,user_id limit 50 offset greatest(p_instructor_offset,0)) i),'[]'::jsonb),
   'total',(select count(*) from visible_sessions),'courseTotal',(select count(*) from visible_courses),'instructorTotal',(select count(*) from visible_instructors),
   'stats',jsonb_build_object('sessions',(select count(*) from visible_sessions),
     'attendees',(select count(distinct a.user_id) from public.live_attendance a where p_teaching and exists(select 1 from visible_sessions s where s.id=a.session_id)),
     'responses',(select count(*) from public.live_activity_responses r join public.live_activities a on a.id=r.activity_id where p_teaching and exists(select 1 from visible_sessions s where s.id=a.session_id)),
     'learners',(select count(distinct user_id) from course_assignments),
     'completed',(select count(*) from course_assignments where completion_percentage>=100),
     'averageProgress',(select coalesce(round(avg(completion_percentage)),0) from course_assignments))
 );
$$;

create or replace function public.instructor_session_attendee_emails(p_org uuid, p_user uuid, p_session uuid)
returns text[] language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(distinct lower(u.email) order by lower(u.email)), array[]::text[])
  from public.live_sessions s
  join public.organization_users m on m.organization_id = s.organization_id
  join public.users u on u.id = m.user_id
  where s.id = p_session and s.organization_id = p_org and s.instructor_id = p_user and s.status = 'scheduled'
    and private.live_audience_allows(p_org,s.course_id,s.id,m.user_id) and m.status = 'active' and m.user_id <> p_user
    and u.email_verified is true and u.is_banned is not true and nullif(trim(u.email), '') is not null;
$$;

create or replace function public.notify_instructor_course(
  p_org uuid, p_user uuid, p_course uuid, p_request uuid, p_kind text,
  p_title text, p_message text, p_url text, p_learner uuid default null
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  recipient_count integer;
begin
  if p_kind not in ('notification', 'message', 'feedback', 'session')
    or (p_kind = 'feedback' and p_learner is null)
    or (p_kind <> 'session' and not exists (select 1 from public.courses where id = p_course and instructor_id = p_user))
    or (p_kind = 'session' and not exists (
      select 1 from public.live_sessions s where s.id=p_request and s.organization_id=p_org
        and s.course_id=p_course and s.instructor_id=p_user and s.status='scheduled'
    ))
    or not exists (
      select 1 from public.organization_users
      where organization_id = p_org and user_id = p_user and status = 'active'
    ) then
    raise insufficient_privilege;
  end if;

  with recipients as (
    select distinct a.user_id
    from public.organization_course_assignments a
    join public.organization_users m on m.organization_id = a.organization_id and m.user_id = a.user_id
    join public.users u on u.id = a.user_id
    where p_kind <> 'session' and a.organization_id = p_org and a.course_id = p_course
      and a.status is distinct from 'cancelled' and m.status = 'active'
      and u.is_banned is not true and a.user_id <> p_user
      and (p_learner is null or p_learner = a.user_id)
    union
    select m.user_id from public.live_sessions s
    join public.organization_users m on m.organization_id=s.organization_id and m.status='active'
    join public.users u on u.id=m.user_id and u.is_banned is not true
    where p_kind='session' and s.id=p_request and s.organization_id=p_org and s.course_id=p_course
      and s.instructor_id=p_user and s.status='scheduled' and m.user_id<>p_user
      and private.live_audience_allows(p_org,s.course_id,s.id,m.user_id)
  ), inserted as (
    insert into public.user_notifications (
      user_id, notification_type, title, message, metadata, priority, status,
      channels_sent, channels_pending, dedup_key, organization_id
    )
    select user_id, 'instructor_' || p_kind, p_title, p_message,
      jsonb_build_object('course_id', p_course, 'sender_id', p_user, 'action_url', p_url),
      'medium', 'unread', '["in_app"]'::jsonb, '[]'::jsonb,
      p_course::text || ':' || p_request::text, p_org
    from recipients on conflict (user_id, notification_type, dedup_key) where dedup_key is not null do nothing
  )
  select count(*) into recipient_count from recipients;

  return recipient_count;
end;
$$;


-- Los contratos reemplazados conservan sus permisos explícitos.
revoke all on function public.live_workspace_authorize(uuid,uuid,uuid),
  public.live_catalog(uuid,uuid,boolean,uuid,integer,integer,integer,integer,text),
  public.instructor_session_attendee_emails(uuid,uuid,uuid),
  public.notify_instructor_course(uuid,uuid,uuid,uuid,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.live_workspace_authorize(uuid,uuid,uuid),
  public.live_catalog(uuid,uuid,boolean,uuid,integer,integer,integer,integer,text),
  public.instructor_session_attendee_emails(uuid,uuid,uuid),
  public.notify_instructor_course(uuid,uuid,uuid,uuid,text,text,text,text,uuid) to service_role;

commit;
