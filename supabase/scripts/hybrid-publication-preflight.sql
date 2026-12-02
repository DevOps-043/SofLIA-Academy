-- SofLIA Academy. Diagnóstico de esquema y configuración de buckets, sin leer objetos ni filas de negocio.
-- Ejecutar en una instancia autorizada para reconciliar el esquema real.
with relevant_tables(name) as (
  values ('organizations'), ('organization_users'), ('organization_instructors'),
    ('users'), ('courses'), ('course_modules'), ('course_lessons'),
    ('lesson_materials'), ('lesson_activities'), ('user_lesson_progress'),
    ('user_course_enrollments'), ('user_quiz_submissions'),
    ('lia_activity_completions'), ('organization_course_assignments'),
    ('organization_course_purchases'), ('hierarchy_course_assignments'),
    ('live_sessions'), ('live_activity_responses'),
    ('hybrid_publication_organizations'), ('hybrid_publication_artifacts'),
    ('hybrid_publication_revisions'), ('hybrid_publication_decisions'),
    ('hybrid_publication_assets'), ('hybrid_publication_live_sessions'),
    ('live_scheduling_requests'), ('live_video_credentials'),
    ('live_studio_state'), ('live_studio_revisions'), ('live_studio_assets')
), actual as (
  select name, to_regclass(format('public.%I', name)) as relation
  from relevant_tables
)
select name, relation is not null as present,
  (select relrowsecurity from pg_class where oid = actual.relation) as rls_enabled,
  array(
    select format('%s %s%s', attname, format_type(atttypid, atttypmod),
      case when attnotnull then ' NOT NULL' else '' end)
    from pg_attribute
    where attrelid = actual.relation and attnum > 0 and not attisdropped
    order by attnum
  ) as columns,
  array(
    select pg_get_constraintdef(oid)
    from pg_constraint
    where conrelid = actual.relation or confrelid = actual.relation
    order by conname
  ) as constraints,
  array(
    select pg_get_indexdef(indexrelid)
    from pg_index
    where indrelid = actual.relation and indisunique
    order by indexrelid
  ) as unique_indexes,
  array(
    select policyname || ' ' || cmd
    from pg_policies
    where schemaname = 'public' and tablename = actual.name
    order by policyname
  ) as policies
from actual
order by name;

with expected(signature) as (
  values ('public.decide_hybrid_publication(uuid,uuid,uuid,text)'),
    ('public.receive_hybrid_publication(uuid,uuid,uuid,bigint,uuid,jsonb)'),
    ('public.stage_hybrid_publication_asset(text,uuid,uuid,text,uuid,uuid,uuid,text,integer,text)'),
    ('public.hybrid_publication_capabilities(uuid,uuid,text,text)'),
    ('public.hybrid_publication_large_video_limit()'),
    ('public.read_hybrid_publication_status(uuid,uuid,uuid,bigint,uuid)'),
    ('public.list_hybrid_publication_reviews(uuid,uuid)'),
    ('public.finalize_hybrid_video_session(uuid,jsonb,text,text,text,uuid,uuid,jsonb,text[])'),
    ('public.activate_hybrid_publication(uuid,uuid,uuid)'),
    ('public.resolve_hybrid_course_media(uuid,uuid,uuid)')
), declared as (
  select signature, to_regprocedure(signature) as routine from expected
)
select signature, routine is not null as present,
  has_function_privilege('service_role', routine, 'EXECUTE') as service_can_execute,
  has_function_privilege('anon', routine, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', routine, 'EXECUTE') as authenticated_can_execute
from declared order by signature;

select id, public, file_size_limit, allowed_mime_types
from storage.buckets
where id in ('hybrid-publication-assets', 'live-studio-assets')
order by id;
