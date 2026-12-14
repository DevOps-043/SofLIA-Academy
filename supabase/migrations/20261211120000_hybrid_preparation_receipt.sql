-- SOFIA Learning. Requiere finalización híbrida, Studio y reserva por plantilla.
-- Aditiva/reentrante: sin backfill ni reimportación de sesiones históricas.
begin;
alter table public.hybrid_publication_live_sessions
  add column if not exists prepared_at timestamptz,
  add column if not exists source_revision bigint,
  add column if not exists preparation_revision bigint;

create or replace function public.confirm_initial_hybrid_preparation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_link public.hybrid_publication_live_sessions;
  v_revision public.hybrid_publication_revisions;
  v_template jsonb; v_materials jsonb; v_scenes jsonb; v_prefix text;
begin
  select * into v_link from public.hybrid_publication_live_sessions where session_id = new.session_id for update;
  if not found then return new; end if;
  select * into strict v_revision from public.hybrid_publication_revisions where publication_id = v_link.publication_id;
  select value into v_template from jsonb_array_elements(v_revision.payload->'session_preparations')
    where value->>'session_id' = v_link.template_id::text;
  select s.organization_id || '/' || s.id || '/' into v_prefix from public.live_sessions s where s.id = new.session_id;
  select coalesce(jsonb_agg((m.value - 'asset_id') || jsonb_build_object(
    'asset_path', v_prefix || (m.value->>'asset_id'), 'mime', a.value->>'mime', 'bytes', a.value->'bytes'
  ) order by m.position), '[]'::jsonb) into v_materials
  from jsonb_array_elements(v_template #> '{template,materials}') with ordinality m(value,position)
  join jsonb_array_elements(v_revision.payload->'assets') a(value) on a.value->>'id' = m.value->>'asset_id';
  select coalesce(jsonb_agg((s.value - 'asset_id') || case when s.value ? 'asset_id'
    then jsonb_build_object('asset_path', v_prefix || (s.value->>'asset_id')) else '{}'::jsonb end order by s.position), '[]'::jsonb)
    into v_scenes from jsonb_array_elements(v_template #> '{template,scenes}') with ordinality s(value,position);
  if v_template is null or new.revision is distinct from 1 or new.state->'revision' is distinct from '1'::jsonb
    or new.state->>'engine_revision' is distinct from ('hybrid:' || v_link.publication_id || ':' || v_link.template_id)
    or new.state->'engine_preparation' is distinct from v_template #> '{template,preparation}'
    or new.state->'materials' is distinct from v_materials or new.state->'scenes' is distinct from v_scenes
    or new.state->'quizzes' is distinct from v_template #> '{template,quizzes}'
    or new.state->'practices' is distinct from v_template #> '{template,practices}'
    or new.state->'answers' is distinct from '[]'::jsonb or new.state->'submissions' is distinct from '[]'::jsonb
    or new.state->'published_document_ids' is distinct from '[]'::jsonb then
    raise exception using message = 'HYBRID_PREPARATION_INVALID', errcode = '22023';
  end if;
  if exists (
    select 1 from (
      select value->>'asset_path' as path from jsonb_array_elements(new.state->'materials')
      union select value->>'asset_path' from jsonb_array_elements(new.state->'scenes') where value ? 'asset_path'
    ) referenced where not exists (
      select 1 from public.live_studio_assets a where a.path = referenced.path
        and a.session_id = new.session_id and a.status = 'attached'
    )
  ) then raise exception using message = 'HYBRID_PREPARATION_INVALID', errcode = '22023'; end if;
  update public.hybrid_publication_live_sessions set prepared_at = clock_timestamp(),
    source_revision = v_revision.revision, preparation_revision = (v_template->>'revision')::bigint
    where session_id = new.session_id and prepared_at is null;
  return new;
end;
$$;
revoke all on function public.confirm_initial_hybrid_preparation() from public, anon, authenticated, service_role;
drop trigger if exists confirm_initial_hybrid_preparation on public.live_studio_state;
create trigger confirm_initial_hybrid_preparation before insert on public.live_studio_state
  for each row execute function public.confirm_initial_hybrid_preparation();
commit;
