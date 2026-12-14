-- SOFIA / Academy. Requiere aprobación/activación v2, In Live y Video SDK.
-- Aditiva, sin backfill ni mutación de sesiones históricas. Reejecutable.
-- Aplicar antes del código solo bajo autorización operativa. Rollback: conservar reservas.
begin;

create table if not exists public.hybrid_template_scheduling_requests (
  source_organization_id uuid not null,
  artifact_id uuid not null,
  template_id uuid not null,
  publication_id uuid not null references public.hybrid_publication_revisions(publication_id),
  request_id uuid not null unique,
  organization_id uuid not null references public.organizations(id),
  actor_id uuid references public.users(id) on delete set null,
  starts_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key(source_organization_id, artifact_id, template_id),
  foreign key(source_organization_id, artifact_id)
    references public.hybrid_publication_artifacts(source_organization_id, artifact_id)
);
alter table public.hybrid_template_scheduling_requests enable row level security;
revoke all on public.hybrid_template_scheduling_requests from public, anon, authenticated, service_role;
grant select on public.hybrid_template_scheduling_requests to service_role;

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
  left join public.hybrid_publication_live_sessions b on b.source_organization_id=v_artifact.source_organization_id
    and b.artifact_id=v_artifact.artifact_id and b.template_id=(t.value->>'session_id')::uuid
  left join public.hybrid_template_scheduling_requests q on q.source_organization_id=v_artifact.source_organization_id
    and q.artifact_id=v_artifact.artifact_id and q.template_id=(t.value->>'session_id')::uuid;

  select count(*) into v_total from public.hybrid_publication_live_sessions b
    join public.live_sessions s on s.id=b.session_id and s.organization_id=p_org and s.course_id=p_course
    where b.source_organization_id=v_artifact.source_organization_id and b.artifact_id=v_artifact.artifact_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'startsAt',x.starts_at,'status',x.status,
    'assignedToYou',x.instructor_id=p_actor,'canManage',v_admin or x.instructor_id=p_actor)
    order by x.starts_at desc,x.id),'[]'::jsonb) into v_sessions from (
    select s.* from public.hybrid_publication_live_sessions b join public.live_sessions s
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
  v_claim public.hybrid_template_scheduling_requests; v_guide jsonb; v_session uuid;
begin
  select * into v_revision from public.hybrid_publication_revisions where publication_id=p_publication;
  select * into v_artifact from public.hybrid_publication_artifacts
    where source_organization_id=v_revision.source_organization_id and artifact_id=v_revision.artifact_id
      and organization_id=p_org for update;
  if v_artifact.course_id is null then raise exception 'HYBRID_SCHEDULING_FORBIDDEN'; end if;
  v_guide:=public.live_course_scheduling_guide(p_org,p_actor,v_artifact.course_id);
  select session_id into v_session from public.hybrid_publication_live_sessions
    where source_organization_id=v_artifact.source_organization_id and artifact_id=v_artifact.artifact_id and template_id=p_template;
  if v_session is not null then return jsonb_build_object('kind','linked','sessionId',v_session); end if;
  if v_guide->>'publicationId' is distinct from p_publication::text or (v_guide->>'canSchedule')::boolean is not true
    or not exists(select 1 from jsonb_array_elements(v_guide->'templates') t where t->>'id'=p_template::text)
    then raise exception 'HYBRID_SCHEDULING_UNAVAILABLE'; end if;
  if p_request is null or p_starts is null or not isfinite(p_starts) or p_starts<=clock_timestamp()
    then raise exception 'HYBRID_SCHEDULING_INVALID'; end if;
  select * into v_claim from public.hybrid_template_scheduling_requests
    where source_organization_id=v_artifact.source_organization_id and artifact_id=v_artifact.artifact_id and template_id=p_template;
  if found then
    if v_claim.request_id is distinct from p_request or v_claim.publication_id is distinct from p_publication
      or v_claim.actor_id is distinct from p_actor or v_claim.starts_at is distinct from p_starts
      then raise exception 'HYBRID_SCHEDULING_RESERVED'; end if;
  else
    insert into public.hybrid_template_scheduling_requests(source_organization_id,artifact_id,template_id,
      publication_id,request_id,organization_id,actor_id,starts_at)
      values(v_artifact.source_organization_id,v_artifact.artifact_id,p_template,p_publication,p_request,p_org,p_actor,p_starts);
  end if;
  return jsonb_build_object('kind','reserved','requestId',p_request);
end $$;

revoke all on function public.live_course_scheduling_guide(uuid,uuid,uuid),
  public.reserve_hybrid_template_schedule(uuid,uuid,uuid,uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.live_course_scheduling_guide(uuid,uuid,uuid),
  public.reserve_hybrid_template_schedule(uuid,uuid,uuid,uuid,uuid,timestamptz) to service_role;
commit;
