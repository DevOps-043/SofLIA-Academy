-- SofLIA Academy. Requiere aprobación v2, Studio y Video SDK.
-- El vínculo impide programar dos veces una plantilla de la misma autoría.
begin;

update storage.buckets
set allowed_mime_types = array_append(allowed_mime_types, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
where id = 'live-studio-assets' and not public
  and not ('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' = any(allowed_mime_types));

create table if not exists public.hybrid_publication_live_sessions (
  source_organization_id uuid not null,
  artifact_id uuid not null,
  template_id uuid not null,
  publication_id uuid not null references public.hybrid_publication_revisions(publication_id),
  session_id uuid not null unique references public.live_sessions(id),
  primary key (source_organization_id, artifact_id, template_id),
  foreign key (source_organization_id, artifact_id)
    references public.hybrid_publication_artifacts(source_organization_id, artifact_id)
);
alter table public.hybrid_publication_live_sessions enable row level security;
revoke all on public.hybrid_publication_live_sessions from public, anon, authenticated, service_role;
grant select on public.hybrid_publication_live_sessions to service_role;

create or replace function public.list_hybrid_publication_reviews(p_org uuid, p_actor uuid)
returns table(publication_id uuid, revision bigint, title text, status text)
language sql stable security definer set search_path = '' as $$
  with actor as (
    select m.role in ('owner','admin') as admin
    from public.organization_users m
    join public.organizations o on o.id = m.organization_id and o.is_active
    join public.users u on u.id = m.user_id and u.is_banned is not true
    where m.organization_id = p_org and m.user_id = p_actor and m.status = 'active'
      and (m.role in ('owner','admin') or exists (
        select 1 from public.organization_instructors i
        where i.organization_id = p_org and i.user_id = p_actor
      ))
  ), visible as (
    select distinct on (a.source_organization_id,a.artifact_id)
      r.publication_id, r.revision, r.payload #>> '{course,title}' as title,
      coalesce(d.status, 'RECEIVED') as status, r.received_at
    from public.hybrid_publication_artifacts a
    join public.hybrid_publication_revisions r using (source_organization_id,artifact_id)
    left join public.hybrid_publication_decisions d using (source_organization_id,artifact_id,revision)
    left join public.courses c on c.id = a.course_id
    cross join actor
    where a.organization_id = p_org and (actor.admin or (d.status = 'APPROVED' and c.instructor_id = p_actor))
    order by a.source_organization_id,a.artifact_id,r.revision desc
  )
  select v.publication_id, v.revision, v.title, v.status from visible v
  order by v.received_at desc, v.publication_id limit 50
$$;
revoke all on function public.list_hybrid_publication_reviews(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_hybrid_publication_reviews(uuid,uuid) to service_role;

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
  if exists (select 1 from public.hybrid_publication_live_sessions
    where source_organization_id = v_revision.source_organization_id
      and artifact_id = v_revision.artifact_id and template_id = p_template) then
    raise exception using message = 'HYBRID_TEMPLATE_ALREADY_SCHEDULED', errcode = '23505';
  end if;

  v_result := public.live_finalize_video_session(p_request,p_session,p_remote,p_password,p_account);
  insert into public.hybrid_publication_live_sessions values (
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
