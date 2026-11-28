-- SofLIA Academy. Aplicar después de las migraciones de decisión y programación.
-- Mantener catálogo, RLS y acceso a archivos al revertir el llamador.
begin;

alter table public.courses add column if not exists hybrid_activated_at timestamptz;
alter table public.courses drop constraint if exists hybrid_course_activation_pending;
do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.courses'::regclass
    and conname = 'hybrid_course_explicit_activation') then
    alter table public.courses add constraint hybrid_course_explicit_activation
      check (hybrid_organization_id is null or is_active is false or hybrid_activated_at is not null);
  end if;
end;
$$;

drop policy if exists hybrid_activities_current_only on public.lesson_activities;
create policy hybrid_activities_current_only on public.lesson_activities as restrictive
  for select to anon, authenticated using (not hybrid_retired);
drop policy if exists hybrid_materials_current_only on public.lesson_materials;
create policy hybrid_materials_current_only on public.lesson_materials as restrictive
  for select to anon, authenticated using (not hybrid_retired);

create or replace function public.activate_hybrid_publication(p_actor uuid, p_org uuid, p_publication uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_revision public.hybrid_publication_revisions%rowtype;
  v_artifact public.hybrid_publication_artifacts%rowtype;
  v_org uuid;
begin
  select * into v_revision from public.hybrid_publication_revisions where publication_id = p_publication;
  if not found then raise exception using message = 'HYBRID_PUBLICATION_FORBIDDEN', errcode = '42501'; end if;
  select academy_organization_id into v_org
  from public.resolve_hybrid_publication_tenant(p_actor, v_revision.source_organization_id);
  if v_org is distinct from p_org then raise exception using message = 'HYBRID_PUBLICATION_FORBIDDEN', errcode = '42501'; end if;
  select * into v_artifact from public.hybrid_publication_artifacts
  where source_organization_id = v_revision.source_organization_id and artifact_id = v_revision.artifact_id
  for update;
  if v_artifact.course_id is null or v_revision.revision is distinct from (
    select max(revision) from public.hybrid_publication_decisions
    where source_organization_id = v_revision.source_organization_id and artifact_id = v_revision.artifact_id
      and status = 'APPROVED'
  ) then raise exception using message = 'HYBRID_PUBLICATION_NOT_APPROVED', errcode = '55000'; end if;
  perform 1 from public.courses c
  join public.organization_users m on m.user_id = c.instructor_id and m.organization_id = v_org
  join public.users u on u.id = m.user_id and u.is_banned is not true
  where c.id = v_artifact.course_id and c.hybrid_organization_id = v_org
    and m.status = 'active' and (m.role in ('owner','admin') or exists (
      select 1 from public.organization_instructors i where i.user_id = m.user_id and i.organization_id = v_org
      for share of i
    ))
  for update of c for share of m,u;
  if not found then raise exception using message = 'HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN', errcode = '42501'; end if;
  update public.course_modules set is_published = true where course_id = v_artifact.course_id and not hybrid_retired;
  update public.course_lessons set is_published = true where hybrid_course_id = v_artifact.course_id and not hybrid_retired;
  if not found then raise exception using message = 'HYBRID_PUBLICATION_NOT_APPROVED', errcode = '55000'; end if;
  update public.courses set is_active = true, hybrid_activated_at = coalesce(hybrid_activated_at, now())
  where id = v_artifact.course_id;
  return v_artifact.course_id;
end;
$$;

create or replace function public.resolve_hybrid_course_media(p_actor uuid, p_course uuid, p_asset uuid)
returns table(object_path text, mime text)
language sql stable security definer set search_path = ''
as $$
  with permitted as (
    select c.id, c.hybrid_organization_id from public.courses c
    join public.organizations o on o.id = c.hybrid_organization_id and o.is_active
    join public.organization_users m on m.organization_id = o.id and m.user_id = p_actor and m.status = 'active'
    join public.users u on u.id = m.user_id and u.is_banned is not true
    where c.id = p_course and c.is_active and c.hybrid_activated_at is not null
      and (c.instructor_id = p_actor
        or exists (select 1 from public.user_course_enrollments e
          where e.course_id = c.id and e.user_id = p_actor and e.organization_id = o.id)
        or exists (select 1 from public.organization_course_assignments a
          where a.course_id = c.id and a.user_id = p_actor and a.organization_id = o.id
            and coalesce(a.status,'assigned') <> 'cancelled'))
  ), lessons as (
    select l.lesson_id, l.hybrid_asset_id, l.hybrid_publication_id
    from public.course_lessons l join permitted p on p.id = l.hybrid_course_id
    join public.course_modules m on m.module_id = l.module_id and m.course_id = p.id
    where l.is_published and m.is_published and not l.hybrid_retired and not m.hybrid_retired
  ), referenced as (
    select l.hybrid_publication_id as publication_id from lessons l where l.hybrid_asset_id = p_asset
    union
    select m.hybrid_publication_id from public.lesson_materials m join lessons l using(lesson_id)
    where m.hybrid_asset_id = p_asset and not m.hybrid_retired
  )
  select 'verified/' || f.source_organization_id || '/' || f.artifact_id || '/' || f.publication_id || '/'
    || f.asset_id || '/' || f.sha256, f.mime
  from referenced r join public.hybrid_publication_assets f using(publication_id)
  where f.asset_id = p_asset and f.verified_at is not null
$$;

revoke all on function public.activate_hybrid_publication(uuid,uuid,uuid),
  public.resolve_hybrid_course_media(uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.activate_hybrid_publication(uuid,uuid,uuid),
  public.resolve_hybrid_course_media(uuid,uuid,uuid) to service_role;

commit;
