-- SofLIA Academy. Requiere las migraciones del receptor y 20261127120000.
-- Sin backfill. Las filas nuevas quedan reservadas hasta habilitar la proyección v2.
-- Rollback de aplicación: retirar el llamador y conservar identidades y decisiones.
begin;

alter table public.course_modules add column if not exists hybrid_source_id text;
alter table public.course_modules add column if not exists hybrid_retired boolean not null default false;
alter table public.course_lessons add column if not exists hybrid_source_id text;
alter table public.course_lessons add column if not exists hybrid_retired boolean not null default false;
alter table public.lesson_activities add column if not exists hybrid_source_id text;
alter table public.lesson_activities add column if not exists hybrid_retired boolean not null default false;
alter table public.lesson_materials add column if not exists hybrid_source_id text;
alter table public.lesson_materials add column if not exists hybrid_retired boolean not null default false;
alter table public.course_lessons add column if not exists hybrid_asset_id uuid;
alter table public.lesson_materials add column if not exists hybrid_asset_id uuid;
alter table public.course_lessons add column if not exists hybrid_publication_id uuid
  references public.hybrid_publication_revisions(publication_id);
alter table public.lesson_materials add column if not exists hybrid_publication_id uuid
  references public.hybrid_publication_revisions(publication_id);

create unique index if not exists hybrid_module_identity_idx
  on public.course_modules(course_id, hybrid_source_id) where hybrid_source_id is not null;
create unique index if not exists hybrid_activity_identity_idx
  on public.lesson_activities(lesson_id, hybrid_source_id) where hybrid_source_id is not null;
create unique index if not exists hybrid_material_identity_idx
  on public.lesson_materials(lesson_id, hybrid_source_id) where hybrid_source_id is not null;

-- Las lecciones pueden cambiar de módulo dentro del mismo curso.
alter table public.course_lessons add column if not exists hybrid_course_id uuid references public.courses(id);
create unique index if not exists hybrid_lesson_identity_idx
  on public.course_lessons(hybrid_course_id, hybrid_source_id) where hybrid_source_id is not null;

-- La proyección de archivos y la activación requieren su propia migración.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.courses'::regclass
      and conname in ('hybrid_course_activation_pending', 'hybrid_course_explicit_activation')) then
    alter table public.courses add constraint hybrid_course_activation_pending
      check (hybrid_organization_id is null or is_active is false) not valid;
  end if;
end;
$$;

-- Reutiliza los triggers del ámbito tenant para impedir altas sobre un borrador aprobado.
create or replace function public.enforce_hybrid_course_scope()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_scope uuid;
  v_active boolean;
begin
  select hybrid_organization_id, is_active into v_scope, v_active
  from public.courses where id = new.course_id;
  if v_scope is not null then
    if new.organization_id is distinct from v_scope then
      raise exception using errcode = '42501', message = 'HYBRID_COURSE_SCOPE_FORBIDDEN';
    end if;
    if v_active is not true then
      raise exception using errcode = '55000', message = 'HYBRID_COURSE_ACTIVATION_PENDING';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_hybrid_course_scope() from public, anon, authenticated, service_role;

create or replace function public.project_hybrid_lesson_content(p_lesson uuid, p_course uuid, p_publication uuid, p_content jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_offset integer;
begin
  select greatest(coalesce(max(activity_order_index), 0), 30 + count(*))::integer into v_offset
  from public.lesson_activities where lesson_id = p_lesson;
  with ordered as (
    select activity_id, row_number() over (order by activity_id) as position
    from public.lesson_activities where lesson_id = p_lesson
  )
  update public.lesson_activities a set activity_order_index = v_offset + ordered.position, hybrid_retired = true
  from ordered where a.activity_id = ordered.activity_id;

  if exists (
    select 1 from jsonb_array_elements(p_content->'activities') item
    join public.lesson_activities old on old.lesson_id = p_lesson and old.hybrid_source_id = item->>'id'
    where old.activity_type <> item->>'type'
  ) then
    raise exception using message = 'HYBRID_PUBLICATION_ACTIVITY_TYPE_CONFLICT', errcode = '22023';
  end if;

  insert into public.lesson_activities(lesson_id, hybrid_source_id, activity_title, activity_type,
    activity_order_index, activity_content, activity_config, activity_schema_version, hybrid_retired)
  select p_lesson, item.value->>'id', item.value->>'title', item.value->>'type', item.ordinality,
    case item.value->>'type'
      when 'quiz' then (item.value - 'id' - 'title' - 'type')::text
      when 'ai_chat' then (item.value->'configuration')::text
      else item.value->>'body'
    end, item.value->'configuration', case when item.value->>'type' = 'ai_chat' then 2 else 1 end, false
  from jsonb_array_elements(p_content->'activities') with ordinality item
  on conflict (lesson_id, hybrid_source_id) where hybrid_source_id is not null do update
  set activity_title = excluded.activity_title, activity_order_index = excluded.activity_order_index,
    activity_content = excluded.activity_content, activity_config = excluded.activity_config,
    activity_schema_version = excluded.activity_schema_version, hybrid_retired = false;

  with retired as (
    select activity_id, row_number() over (order by activity_id) as position
    from public.lesson_activities where lesson_id = p_lesson and hybrid_retired
  )
  update public.lesson_activities a set activity_order_index = 30 + retired.position
  from retired where a.activity_id = retired.activity_id;

  select greatest(coalesce(max(material_order_index), 0), 30 + count(*))::integer into v_offset
  from public.lesson_materials where lesson_id = p_lesson;
  with ordered as (
    select material_id, row_number() over (order by material_id) as position
    from public.lesson_materials where lesson_id = p_lesson
  )
  update public.lesson_materials m set material_order_index = v_offset + ordered.position, hybrid_retired = true
  from ordered where m.material_id = ordered.material_id;

  insert into public.lesson_materials(lesson_id, hybrid_source_id, material_title, material_type,
    material_order_index, hybrid_asset_id, hybrid_publication_id, hybrid_retired, file_url, is_downloadable)
  select p_lesson, item.value->>'id', item.value->>'title', 'document', item.ordinality,
    (item.value->>'asset_id')::uuid, p_publication, false,
    '/api/courses/hybrid-media/' || p_course || '/' || (item.value->>'asset_id'), true
  from jsonb_array_elements(p_content->'attachments') with ordinality item
  on conflict (lesson_id, hybrid_source_id) where hybrid_source_id is not null do update
  set material_title = excluded.material_title, material_order_index = excluded.material_order_index,
    hybrid_asset_id = excluded.hybrid_asset_id, hybrid_publication_id = excluded.hybrid_publication_id,
    hybrid_retired = false, file_url = excluded.file_url, is_downloadable = true;

  with retired as (
    select material_id, row_number() over (order by material_id) as position
    from public.lesson_materials where lesson_id = p_lesson and hybrid_retired
  )
  update public.lesson_materials m set material_order_index = 30 + retired.position
  from retired where m.material_id = retired.material_id;
end;
$$;

revoke all on function public.project_hybrid_lesson_content(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.decide_hybrid_publication(
  p_actor uuid, p_organization uuid, p_publication uuid, p_decision text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision public.hybrid_publication_revisions%rowtype;
  v_artifact public.hybrid_publication_artifacts%rowtype;
  v_organization uuid;
  v_previous text;
  v_course uuid;
  v_active boolean := false;
  v_instructor uuid;
  v_payload jsonb;
  v_module jsonb;
  v_lesson jsonb;
  v_content jsonb;
  v_module_id uuid;
  v_lesson_id uuid;
  v_offset integer;
  v_duration integer;
  v_module_order integer := 0;
  v_lesson_order integer;
  v_now timestamptz := statement_timestamp();
begin
  if p_actor is null or p_organization is null or p_publication is null
    or p_decision is null or p_decision not in ('APPROVED', 'REJECTED') then
    raise exception using message = 'HYBRID_PUBLICATION_INVALID', errcode = '22023';
  end if;

  select r.* into v_revision from public.hybrid_publication_revisions r
  join public.hybrid_publication_organizations o using (source_organization_id)
  where r.publication_id = p_publication and o.organization_id = p_organization;
  if not found then
    raise exception using message = 'HYBRID_PUBLICATION_FORBIDDEN', errcode = '42501';
  end if;
  select academy_organization_id into v_organization
  from public.resolve_hybrid_publication_tenant(p_actor, v_revision.source_organization_id);

  select * into strict v_artifact from public.hybrid_publication_artifacts
  where source_organization_id = v_revision.source_organization_id
    and artifact_id = v_revision.artifact_id and organization_id = v_organization
  for update;

  select status into v_previous from public.hybrid_publication_decisions
  where source_organization_id = v_revision.source_organization_id
    and artifact_id = v_revision.artifact_id and revision = v_revision.revision;
  if v_previous is not null then
    if v_previous <> p_decision then
      raise exception using message = 'HYBRID_PUBLICATION_DECISION_CONFLICT', errcode = '23505';
    end if;
    return jsonb_build_object('status', v_previous, 'course_id',
      case when v_previous = 'APPROVED' then v_artifact.course_id end);
  end if;
  if exists (select 1 from public.hybrid_publication_revisions
    where source_organization_id = v_revision.source_organization_id
      and artifact_id = v_revision.artifact_id and revision > v_revision.revision) then
    raise exception using message = 'HYBRID_PUBLICATION_STALE', errcode = '22023';
  end if;

  v_course := v_artifact.course_id;
  v_payload := v_revision.payload;
  if p_decision = 'APPROVED' then
    v_instructor := (v_payload #>> '{course,instructor_id}')::uuid;
    perform 1 from public.organization_users member
    join public.users instructor on instructor.id = member.user_id and instructor.is_banned is not true
    where member.organization_id = v_organization and member.user_id = v_instructor
      and member.status = 'active'
      and (member.role in ('owner','admin') or exists (
        select 1 from public.organization_instructors capability
        where capability.organization_id = v_organization and capability.user_id = v_instructor
        for share of capability
      ))
    for share of member, instructor;
    if not found then
      raise exception using message = 'HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN', errcode = '42501';
    end if;

    select ceil(sum((item->>'duration_seconds')::integer) / 60.0)::integer into v_duration
    from jsonb_array_elements(v_payload->'lessons') item;
    if v_duration is null then
      raise exception using message = 'HYBRID_PUBLICATION_INVALID', errcode = '22023';
    end if;

    if v_course is null then
      insert into public.courses(title, slug, description, category, level, instructor_id, duration_total_minutes,
        hybrid_organization_id, is_active, approval_status, approved_by, approved_at)
      values (v_payload #>> '{course,title}', v_payload #>> '{course,slug}', v_payload #>> '{course,description}',
        v_payload #>> '{course,category}', v_payload #>> '{course,level}', v_instructor, v_duration,
        v_organization, false, 'approved', p_actor, v_now)
      on conflict (slug) do nothing returning id into v_course;
      if v_course is null then
        raise exception using message = 'HYBRID_PUBLICATION_SLUG_CONFLICT', errcode = '23505';
      end if;
      update public.hybrid_publication_artifacts set course_id = v_course
      where source_organization_id = v_revision.source_organization_id and artifact_id = v_revision.artifact_id;
    else
      begin
        update public.courses set title = v_payload #>> '{course,title}', slug = v_payload #>> '{course,slug}',
          description = v_payload #>> '{course,description}', category = v_payload #>> '{course,category}',
          level = v_payload #>> '{course,level}', instructor_id = v_instructor,
          duration_total_minutes = v_duration, approval_status = 'approved', approved_by = p_actor,
          approved_at = v_now, updated_at = v_now
        where id = v_course and hybrid_organization_id = v_organization
        returning is_active is true into v_active;
        if not found then
          raise exception using message = 'HYBRID_PUBLICATION_COURSE_UNAVAILABLE', errcode = '22023';
        end if;
      exception when unique_violation then
        raise exception using message = 'HYBRID_PUBLICATION_SLUG_CONFLICT', errcode = '23505';
      end;
    end if;

    -- Las posiciones altas quedan fuera del tramo activo. Se reasignan en cada
    -- revisión para admitir intercambios con índices únicos inmediatos.
    select greatest(coalesce(max(module_order_index), 0), 300 + count(*))::integer into v_offset
    from public.course_modules where course_id = v_course;
    with ordered as (
      select module_id, row_number() over (order by module_id) as position
      from public.course_modules where course_id = v_course
    )
    update public.course_modules m set module_order_index = v_offset + ordered.position,
      is_published = false, hybrid_retired = true
    from ordered where m.module_id = ordered.module_id;
    select greatest(coalesce(max(lesson_order_index), 0), 300 + count(*))::integer into v_offset
    from public.course_lessons where hybrid_course_id = v_course;
    with ordered as (
      select lesson_id, row_number() over (order by lesson_id) as position
      from public.course_lessons where hybrid_course_id = v_course
    )
    update public.course_lessons l set lesson_order_index = v_offset + ordered.position,
      is_published = false, hybrid_retired = true
    from ordered where l.lesson_id = ordered.lesson_id;

    for v_module in select value from jsonb_array_elements(v_payload #> '{delivery,curriculum}') loop
      if not exists (select 1 from jsonb_array_elements(v_module->'lessons') item
        where (v_payload #> '{delivery,academy_lesson_ids}') ? (item->>'lesson_id')) then continue; end if;
      v_module_order := v_module_order + 1;
      insert into public.course_modules(course_id, hybrid_source_id, module_title, module_order_index, is_published)
      values (v_course, v_module->>'module_id', v_module->>'title', v_module_order, v_active)
      on conflict (course_id, hybrid_source_id) where hybrid_source_id is not null do update
      set module_title = excluded.module_title, module_order_index = excluded.module_order_index,
        hybrid_retired = false, is_published = excluded.is_published,
        updated_at = v_now
      returning module_id into v_module_id;

      v_lesson_order := 0;
      for v_lesson, v_content in
        select item.value, content.value
        from jsonb_array_elements(v_module->'lessons') with ordinality item
        join jsonb_array_elements(v_payload->'lessons') content
          on content.value->>'lesson_id' = item.value->>'lesson_id'
        order by item.ordinality
      loop
        v_lesson_order := v_lesson_order + 1;
        insert into public.course_lessons(module_id, hybrid_course_id, hybrid_source_id, lesson_title, lesson_order_index,
          instructor_id, video_provider, video_provider_id, hybrid_asset_id, hybrid_publication_id, duration_seconds, total_duration_minutes,
          summary_content, transcript_content, is_published)
        values (v_module_id, v_course, v_lesson->>'lesson_id', v_lesson->>'title', v_lesson_order,
          v_instructor, case when v_content #>> '{video,provider}' = 'file' then 'direct' else v_content #>> '{video,provider}' end,
          coalesce(v_content #>> '{video,video_id}',
            '/api/courses/hybrid-media/' || v_course || '/' || (v_content #>> '{video,asset_id}')),
          (v_content #>> '{video,asset_id}')::uuid, p_publication, (v_content->>'duration_seconds')::integer,
          ceil((v_content->>'duration_seconds')::numeric / 60)::integer,
          v_content->>'summary', v_content->>'transcription', v_active)
        on conflict (hybrid_course_id, hybrid_source_id) where hybrid_source_id is not null do update
        set module_id = excluded.module_id, lesson_title = excluded.lesson_title, lesson_order_index = excluded.lesson_order_index,
          instructor_id = excluded.instructor_id, video_provider = excluded.video_provider, video_provider_id = excluded.video_provider_id,
          hybrid_asset_id = excluded.hybrid_asset_id, hybrid_publication_id = excluded.hybrid_publication_id, duration_seconds = excluded.duration_seconds,
          total_duration_minutes = excluded.total_duration_minutes, summary_content = excluded.summary_content,
          transcript_content = excluded.transcript_content, hybrid_retired = false,
          is_published = excluded.is_published, updated_at = v_now
        returning lesson_id into v_lesson_id;
        perform public.project_hybrid_lesson_content(v_lesson_id, v_course, p_publication, v_content);
      end loop;
    end loop;
    if v_module_order = 0 then
      raise exception using message = 'HYBRID_PUBLICATION_INVALID', errcode = '22023';
    end if;
    with retired as (
      select module_id, row_number() over (order by module_id) as position
      from public.course_modules where course_id = v_course and hybrid_retired
    )
    update public.course_modules m set module_order_index = 300 + retired.position
    from retired where m.module_id = retired.module_id;
    with retired as (
      select lesson_id, row_number() over (order by lesson_id) as position
      from public.course_lessons where hybrid_course_id = v_course and hybrid_retired
    )
    update public.course_lessons l set lesson_order_index = 300 + retired.position
    from retired where l.lesson_id = retired.lesson_id;
  end if;

  insert into public.hybrid_publication_decisions(source_organization_id, artifact_id, revision, status, reviewed_by)
  values (v_revision.source_organization_id, v_revision.artifact_id, v_revision.revision, p_decision, p_actor);

  return jsonb_build_object('status', p_decision, 'course_id', case when p_decision = 'APPROVED' then v_course end);
end;
$$;

revoke all on function public.decide_hybrid_publication(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.decide_hybrid_publication(uuid, uuid, uuid, text) to service_role;

commit;
