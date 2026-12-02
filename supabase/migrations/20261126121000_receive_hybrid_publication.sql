-- Instancia SOFIA (Academy). Requiere 20261126120500.
-- El backend autentica el transporte y valida el paquete completo antes del RPC.
-- El RPC vuelve a comprobar tenant y membresía. Solo registra recepción privada.
-- Para revertir la aplicación, retirar el llamador y conservar las revisiones.
begin;

create or replace function public.receive_hybrid_publication(
  p_actor uuid,
  p_source_organization uuid,
  p_artifact uuid,
  p_revision bigint,
  p_publication uuid,
  p_payload jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization uuid;
  v_slug text;
  v_previous_id uuid;
  v_previous_payload jsonb;
  v_status text;
begin
  if p_actor is null or p_source_organization is null or p_artifact is null
    or p_revision is null or p_revision not between 1 and 9007199254740991
    or p_publication is null or p_payload is null
    or jsonb_typeof(p_payload->'assets') is distinct from 'array'
    or not (p_payload @> jsonb_build_object('source', jsonb_build_object(
      'platform', 'courseengine', 'version', '2.0',
      'organization_id', p_source_organization, 'artifact_id', p_artifact,
      'revision', p_revision, 'publication_id', p_publication
    ), 'delivery', jsonb_build_object('mode', 'HYBRID')))
    or octet_length(p_payload::text) > 16777216 then
    raise exception using message = 'HYBRID_PUBLICATION_INVALID', errcode = '22023';
  end if;

  select academy_organization_id, academy_slug into v_organization, v_slug
  from public.resolve_hybrid_publication_tenant(p_actor, p_source_organization);

  insert into public.hybrid_publication_artifacts(source_organization_id, artifact_id, organization_id)
  select p_source_organization, p_artifact, v_organization
  where v_slug = p_payload #>> '{source,organization_slug}'
  on conflict (source_organization_id, artifact_id) do nothing;

  -- Aprobación y recepción deben serializarse sobre la misma fila.
  perform 1 from public.hybrid_publication_artifacts
  where source_organization_id = p_source_organization and artifact_id = p_artifact
  for update;
  if not found then
    raise exception using message = 'HYBRID_PUBLICATION_FORBIDDEN', errcode = '42501';
  end if;

  select publication_id, payload into v_previous_id, v_previous_payload
  from public.hybrid_publication_revisions
  where source_organization_id = p_source_organization
    and artifact_id = p_artifact and revision = p_revision;

  -- Un cambio de slug no invalida el recibo anterior de la misma organización.
  if v_previous_id = p_publication and v_previous_payload = p_payload then
    select status into v_status from public.hybrid_publication_decisions
    where source_organization_id = p_source_organization
      and artifact_id = p_artifact and revision = p_revision;
    return coalesce(v_status, 'RECEIVED');
  end if;

  if v_slug is null or v_slug is distinct from (p_payload #>> '{source,organization_slug}') then
    raise exception using message = 'HYBRID_PUBLICATION_FORBIDDEN', errcode = '42501';
  end if;
  if v_previous_id is not null then
    raise exception using message = 'HYBRID_PUBLICATION_REVISION_CONFLICT', errcode = '23505';
  end if;

  if exists (select 1 from public.hybrid_publication_revisions
    where source_organization_id = p_source_organization and artifact_id = p_artifact and revision > p_revision) then
    raise exception using message = 'HYBRID_PUBLICATION_STALE', errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'assets') expected
    where not exists (
      select 1 from public.hybrid_publication_assets file
      where file.source_organization_id = p_source_organization and file.artifact_id = p_artifact
        and file.publication_id = p_publication and file.verified_at is not null
        and expected.value = jsonb_build_object(
          'id', file.asset_id, 'mime', file.mime, 'bytes', file.bytes, 'sha256', file.sha256
        )
    )
  ) then
    raise exception using message = 'HYBRID_PUBLICATION_ASSETS_PENDING', errcode = '22023';
  end if;

  insert into public.hybrid_publication_revisions(
    source_organization_id, artifact_id, revision, publication_id, payload, received_by
  ) values (
    p_source_organization, p_artifact, p_revision, p_publication, p_payload, p_actor
  ) on conflict (publication_id) do nothing;
  if not found then
    raise exception using message = 'HYBRID_PUBLICATION_ID_CONFLICT', errcode = '23505';
  end if;

  return 'RECEIVED';
end;
$$;

revoke all on function public.receive_hybrid_publication(uuid, uuid, uuid, bigint, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.receive_hybrid_publication(uuid, uuid, uuid, bigint, uuid, jsonb)
  to service_role;

commit;
