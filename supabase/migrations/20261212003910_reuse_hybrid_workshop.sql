-- SOFIA / Academy. Requiere reserva guiada, Video SDK y recibo de preparación.
-- Reejecutable. Conserva filas históricas y amplía las claves para admitir nuevas ediciones.
-- Aplicar antes de la app. Para revertir la app, conservar vínculos y reservas de todas las ediciones.
begin;

alter table public.hybrid_publication_live_sessions
  drop constraint if exists hybrid_publication_live_sessions_pkey,
  add primary key (source_organization_id,artifact_id,template_id,session_id);

alter table public.hybrid_template_scheduling_requests
  drop constraint if exists hybrid_template_scheduling_requests_pkey,
  add primary key (source_organization_id,artifact_id,template_id,request_id);

-- Los permisos de la guía y la reserva se conservan al reemplazar sus cuerpos.
create or replace function public.live_course_scheduling_guide(p_org uuid, p_actor uuid, p_course uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_course public.courses; v_artifact public.hybrid_publication_artifacts;
  v_revision public.hybrid_publication_revisions; v_admin boolean;
  v_templates jsonb; v_sessions jsonb; v_total bigint;
begin
  select m.role in ('owner','admin') into v_admin
  from public.organization_users m join public.organizations o on o.id=m.organization_id and o.is_active
  join public.users u on u.id=m.user_id and u.is_banned is not true
  where m.organization_id=p_org and m.user_id=p_actor and m.status='active'
    and (m.role in ('owner','admin') or exists(select 1 from public.organization_instructors i
      where i.organization_id=p_org and i.user_id=p_actor));
  if not found then raise exception 'HYBRID_SCHEDULING_FORBIDDEN'; end if;
  select * into v_course from public.courses c where c.id=p_course
    and (c.hybrid_organization_id is null or c.hybrid_organization_id=p_org)
    and (c.instructor_id=p_actor or (v_admin and c.hybrid_organization_id=p_org));
  if not found then raise exception 'HYBRID_SCHEDULING_FORBIDDEN'; end if;
  if v_course.hybrid_organization_id is null then
    return jsonb_build_object('kind','standard','courseId',p_course);
  end if;
  select * into v_artifact from public.hybrid_publication_artifacts
    where organization_id=p_org and course_id=p_course;
  select r.* into v_revision from public.hybrid_publication_revisions r
    join public.hybrid_publication_decisions d using(source_organization_id,artifact_id,revision)
    where r.source_organization_id=v_artifact.source_organization_id and r.artifact_id=v_artifact.artifact_id
      and d.status='APPROVED' order by r.revision desc limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',t.value->>'session_id','title',s.value->>'title','minutes',(s.value->>'minutes')::integer,
    'sessionId',b.session_id,
    'reservation',case when q.request_id is null then null else jsonb_build_object(
      'requestId',q.request_id,'startsAt',q.starts_at,
      'canResume',coalesce(q.actor_id=p_actor and q.publication_id=v_revision.publication_id,false)
    ) end) order by t.ordinality),'[]'::jsonb) into v_templates
  from jsonb_array_elements(v_revision.payload->'session_preparations') with ordinality t(value,ordinality)
  join lateral jsonb_array_elements(v_revision.payload#>'{delivery,sessions}') s(value)
    on s.value->>'session_id'=t.value->>'session_id'
  left join lateral (
    select b.session_id from public.hybrid_publication_live_sessions b
    join public.live_sessions s on s.id=b.session_id and s.organization_id=p_org and s.course_id=p_course
    where b.source_organization_id=v_artifact.source_organization_id and b.artifact_id=v_artifact.artifact_id
      and b.template_id=(t.value->>'session_id')::uuid
    order by s.starts_at desc, s.id limit 1
  ) b on true
  left join lateral (
    select q.* from public.hybrid_template_scheduling_requests q
    where q.source_organization_id=v_artifact.source_organization_id and q.artifact_id=v_artifact.artifact_id
      and q.template_id=(t.value->>'session_id')::uuid
      and not exists (select 1 from public.hybrid_publication_live_sessions b where b.session_id=q.request_id)
    order by q.created_at desc, q.request_id limit 1
  ) q on true;

  select count(*) into v_total from public.hybrid_publication_live_sessions b
    join public.live_sessions s on s.id=b.session_id and s.organization_id=p_org and s.course_id=p_course
    where b.source_organization_id=v_artifact.source_organization_id and b.artifact_id=v_artifact.artifact_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'templateId',x.template_id,'title',x.title,'startsAt',x.starts_at,'status',x.status,
    'assignedToYou',x.instructor_id=p_actor,'canManage',v_admin or x.instructor_id=p_actor)
    order by x.starts_at desc,x.id),'[]'::jsonb) into v_sessions from (
    select s.*, b.template_id from public.hybrid_publication_live_sessions b join public.live_sessions s
      on s.id=b.session_id and s.organization_id=p_org and s.course_id=p_course
    where b.source_organization_id=v_artifact.source_organization_id and b.artifact_id=v_artifact.artifact_id
    order by s.starts_at desc,s.id limit 50
  ) x;
  return jsonb_build_object('kind','hybrid','courseId',p_course,'publicationId',v_revision.publication_id,
    'revision',v_revision.revision,'isAdmin',v_admin,
    'canSchedule',coalesce(v_revision.publication_id is not null and v_course.is_active
      and v_course.hybrid_activated_at is not null and v_course.instructor_id=p_actor,false),
    'templates',v_templates,'sessions',v_sessions,'hasMoreSessions',v_total>50);
end $$;

create or replace function public.reserve_hybrid_template_schedule(
  p_org uuid,p_actor uuid,p_publication uuid,p_template uuid,p_request uuid,p_starts timestamptz
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_revision public.hybrid_publication_revisions; v_artifact public.hybrid_publication_artifacts;
  v_claim public.hybrid_template_scheduling_requests; v_guide jsonb;
begin
  select * into v_revision from public.hybrid_publication_revisions where publication_id=p_publication;
  select * into v_artifact from public.hybrid_publication_artifacts
    where source_organization_id=v_revision.source_organization_id and artifact_id=v_revision.artifact_id
      and organization_id=p_org for update;
  if v_artifact.course_id is null then raise exception 'HYBRID_SCHEDULING_FORBIDDEN'; end if;

  v_guide:=public.live_course_scheduling_guide(p_org,p_actor,v_artifact.course_id);
  select * into v_claim from public.hybrid_template_scheduling_requests where request_id=p_request;
  if found then
    if v_claim.organization_id is distinct from p_org or v_claim.actor_id is distinct from p_actor
      or v_claim.publication_id is distinct from p_publication or v_claim.template_id is distinct from p_template
      or v_claim.starts_at is distinct from p_starts then
      raise exception 'HYBRID_SCHEDULING_REQUEST_MISMATCH';
    end if;
    -- Video SDK conserva request_id como id de sesión. Solo su propio reintento recupera el vínculo.
    if exists (select 1 from public.hybrid_publication_live_sessions b
      where b.session_id=p_request and b.publication_id=p_publication and b.template_id=p_template) then
      return jsonb_build_object('kind','linked','sessionId',p_request);
    end if;
  end if;

  if v_guide->>'publicationId' is distinct from p_publication::text or (v_guide->>'canSchedule')::boolean is not true
    or not exists(select 1 from jsonb_array_elements(v_guide->'templates') t where t->>'id'=p_template::text)
    then raise exception 'HYBRID_SCHEDULING_UNAVAILABLE'; end if;
  if p_request is null or p_starts is null or not isfinite(p_starts) or p_starts<=clock_timestamp()
    then raise exception 'HYBRID_SCHEDULING_INVALID'; end if;
  if v_claim.request_id is null then
    if exists (
      select 1 from public.hybrid_publication_live_sessions b join public.live_sessions s on s.id=b.session_id
      where b.source_organization_id=v_artifact.source_organization_id and b.artifact_id=v_artifact.artifact_id
        and b.template_id=p_template and s.starts_at=p_starts and s.status in ('scheduled','live')
    ) then raise exception 'HYBRID_SCHEDULING_SLOT_TAKEN'; end if;
    if exists (select 1 from public.hybrid_template_scheduling_requests q
      where q.source_organization_id=v_artifact.source_organization_id and q.artifact_id=v_artifact.artifact_id
        and q.template_id=p_template
        and not exists (select 1 from public.hybrid_publication_live_sessions b where b.session_id=q.request_id)
    ) then raise exception 'HYBRID_SCHEDULING_RESERVED'; end if;
    -- Un UUID ya usado por In Live no puede convertirse en una reserva híbrida.
    if exists(select 1 from public.live_scheduling_requests where id=p_request)
      then raise exception 'HYBRID_SCHEDULING_REQUEST_MISMATCH'; end if;
    begin
      insert into public.hybrid_template_scheduling_requests(source_organization_id,artifact_id,template_id,
        publication_id,request_id,organization_id,actor_id,starts_at)
        values(v_artifact.source_organization_id,v_artifact.artifact_id,p_template,p_publication,p_request,p_org,p_actor,p_starts);
    exception when unique_violation then
      raise exception 'HYBRID_SCHEDULING_REQUEST_MISMATCH';
    end;
  end if;
  return jsonb_build_object('kind','reserved','requestId',p_request);
end $$;

create or replace function public.finalize_hybrid_video_session(
  p_request uuid, p_session jsonb, p_remote text, p_password text, p_account text,
  p_publication uuid, p_template uuid, p_state jsonb, p_assets text[]
)
returns public.live_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision public.hybrid_publication_revisions%rowtype;
  v_artifact public.hybrid_publication_artifacts%rowtype;
  v_result public.live_sessions;
  v_template jsonb;
  v_attached integer;
begin
  select * into strict v_revision from public.hybrid_publication_revisions where publication_id = p_publication;
  select * into strict v_artifact from public.hybrid_publication_artifacts
  where source_organization_id = v_revision.source_organization_id and artifact_id = v_revision.artifact_id
  for update;
  if v_artifact.organization_id is distinct from (p_session->>'organization_id')::uuid
    or v_artifact.course_id is distinct from (p_session->>'course_id')::uuid
    or not exists (
      select 1 from public.hybrid_publication_decisions d
      where d.source_organization_id = v_revision.source_organization_id and d.artifact_id = v_revision.artifact_id
        and d.status = 'APPROVED' and d.revision = v_revision.revision
    )
    or exists (
      select 1 from public.hybrid_publication_decisions d
      where d.source_organization_id = v_revision.source_organization_id and d.artifact_id = v_revision.artifact_id
        and d.status = 'APPROVED' and d.revision > v_revision.revision
    ) then
    raise exception using message = 'HYBRID_TEMPLATE_UNAVAILABLE', errcode = '55000';
  end if;
  select value into v_template from jsonb_array_elements(v_revision.payload->'session_preparations')
  where (value->>'session_id')::uuid = p_template;
  if not found or (v_template #>> '{template,preparation,minutes}')::integer
      is distinct from (p_session->>'duration_minutes')::integer
    or (p_session->>'starts_at')::timestamptz <= clock_timestamp()
    or p_state->>'engine_revision' is distinct from ('hybrid:' || p_publication || ':' || p_template)
    or (p_state->>'revision')::integer is distinct from 1 then
    raise exception using message = 'HYBRID_TEMPLATE_INVALID', errcode = '22023';
  end if;
  if not exists (select 1 from public.hybrid_template_scheduling_requests q
    where q.request_id=p_request and q.publication_id=p_publication and q.template_id=p_template
      and q.organization_id=v_artifact.organization_id and q.actor_id=(p_session->>'instructor_id')::uuid
      and q.starts_at=(p_session->>'starts_at')::timestamptz)
    or not exists (select 1 from public.courses c where c.id=v_artifact.course_id
      and c.hybrid_organization_id=v_artifact.organization_id and c.is_active and c.hybrid_activated_at is not null) then
    raise exception using message = 'HYBRID_TEMPLATE_UNAVAILABLE', errcode = '55000';
  end if;
  if exists (select 1 from public.hybrid_publication_live_sessions b join public.live_sessions s on s.id=b.session_id
    where b.source_organization_id=v_revision.source_organization_id and b.artifact_id=v_revision.artifact_id
      and b.template_id=p_template and s.starts_at=(p_session->>'starts_at')::timestamptz
      and s.status in ('scheduled','live')) then
    raise exception using message = 'HYBRID_SCHEDULING_SLOT_TAKEN', errcode = '23505';
  end if;

  v_result := public.live_finalize_video_session(p_request,p_session,p_remote,p_password,p_account);
  insert into public.hybrid_publication_live_sessions
    (source_organization_id,artifact_id,template_id,publication_id,session_id) values (
    v_revision.source_organization_id,v_revision.artifact_id,p_template,p_publication,v_result.id
  );
  if exists (select 1 from unnest(p_assets) path where path not like v_artifact.organization_id || '/' || p_request || '/%') then
    raise exception using message = 'HYBRID_TEMPLATE_INVALID_ASSET', errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_assets) asset(path)
    where not exists (select 1 from public.live_studio_assets a where a.path = asset.path
      and a.session_id is null and a.status = 'staged')
  ) then
    raise exception using message = 'HYBRID_TEMPLATE_INVALID_ASSET', errcode = '22023';
  end if;
  update public.live_studio_assets set session_id = v_result.id, status = 'attached'
  where path = any(p_assets) and session_id is null and status = 'staged';
  get diagnostics v_attached = row_count;
  if v_attached is distinct from cardinality(p_assets) then
    raise exception using message = 'HYBRID_TEMPLATE_INVALID_ASSET', errcode = '22023';
  end if;
  insert into public.live_studio_state(session_id, revision, state) values (v_result.id, 1, p_state);
  insert into public.live_studio_revisions(session_id, revision) values (v_result.id, 1);
  return v_result;
end;
$$;

revoke all on function public.finalize_hybrid_video_session(uuid,jsonb,text,text,text,uuid,uuid,jsonb,text[])
  from public, anon, authenticated, service_role;
grant execute on function public.finalize_hybrid_video_session(uuid,jsonb,text,text,text,uuid,uuid,jsonb,text[])
  to service_role;

commit;
