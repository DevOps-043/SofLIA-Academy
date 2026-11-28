-- SofLIA Academy. Requiere recepción y decisiones v2.
-- Consulta sin efectos secundarios para reconciliar estados en Courseforge.
begin;

create or replace function public.read_hybrid_publication_status(
  p_actor uuid, p_source_organization uuid, p_artifact uuid, p_revision bigint, p_publication uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization uuid;
  v_status text;
begin
  select academy_organization_id into v_organization
  from public.resolve_hybrid_publication_tenant(p_actor, p_source_organization);

  select coalesce(d.status, 'RECEIVED') into v_status
  from public.hybrid_publication_revisions r
  join public.hybrid_publication_artifacts a using (source_organization_id, artifact_id)
  left join public.hybrid_publication_decisions d using (source_organization_id, artifact_id, revision)
  where r.source_organization_id = p_source_organization and a.organization_id = v_organization
    and r.artifact_id = p_artifact and r.revision = p_revision and r.publication_id = p_publication;
  if not found then
    raise exception using message = 'HYBRID_PUBLICATION_NOT_FOUND', errcode = 'P0002';
  end if;
  return v_status;
end;
$$;

revoke all on function public.read_hybrid_publication_status(uuid, uuid, uuid, bigint, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.read_hybrid_publication_status(uuid, uuid, uuid, bigint, uuid) to service_role;

commit;
