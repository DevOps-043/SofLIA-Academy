-- SOFIA Academy. Diagnóstico de esquema solamente, sin leer filas de negocio.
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
    ('hybrid_publication_assets')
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
