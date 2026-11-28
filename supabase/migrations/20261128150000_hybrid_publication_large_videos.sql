-- SofLIA Academy. Aumenta el límite solo para los videos asíncronos.
-- El bucket y sus políticas siguen privados. Mantener esta migración si ya existen objetos grandes.
begin;

update storage.buckets set file_size_limit = 268435456
where id = 'hybrid-publication-assets' and public is false and file_size_limit = 26214400;

do $$
begin
  if not exists (select 1 from storage.buckets
    where id = 'hybrid-publication-assets' and public is false and file_size_limit = 268435456)
  then raise exception 'Configuración inesperada del bucket de publicación híbrida';
  end if;
end;
$$;

alter table public.hybrid_publication_assets drop constraint if exists hybrid_publication_assets_bytes_check;
alter table public.hybrid_publication_assets drop constraint if exists hybrid_publication_assets_mime_size_check;
alter table public.hybrid_publication_assets add constraint hybrid_publication_assets_mime_size_check
  check (bytes between 1 and (case when mime in ('video/mp4', 'video/webm') then 268435456 else 26214400 end));

create or replace function public.stage_hybrid_publication_asset(
  p_operation text,
  p_actor uuid,
  p_source_organization uuid,
  p_source_slug text,
  p_artifact uuid,
  p_publication uuid,
  p_asset uuid,
  p_mime text,
  p_bytes integer,
  p_sha256 text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slug text;
  v_mime text;
  v_size integer;
  v_digest text;
  v_verified_at timestamptz;
  v_count bigint;
  v_bytes bigint;
begin
  if p_operation is null or p_operation not in ('reserve', 'inspect', 'confirm')
    or p_artifact is null or p_publication is null or p_asset is null
    or p_mime is null or p_bytes is null or p_bytes not between 1 and
      (case when p_mime in ('video/mp4', 'video/webm') then 268435456 else 26214400 end)
    or p_sha256 is null or p_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception using message = 'HYBRID_PUBLICATION_INVALID', errcode = '22023';
  end if;
  select academy_slug into v_slug
  from public.resolve_hybrid_publication_tenant(p_actor, p_source_organization);
  if v_slug is null or v_slug is distinct from p_source_slug then
    raise exception using message = 'HYBRID_PUBLICATION_FORBIDDEN', errcode = '42501';
  end if;

  -- Una publicación tiene un presupuesto común para las reservas de todos sus archivos.
  perform pg_advisory_xact_lock(hashtextextended(
    'hybrid-publication-assets:' || p_source_organization || ':' || p_artifact || ':' || p_publication, 0
  ));
  select mime, bytes, sha256, verified_at into v_mime, v_size, v_digest, v_verified_at
  from public.hybrid_publication_assets
  where source_organization_id = p_source_organization and artifact_id = p_artifact
    and publication_id = p_publication and asset_id = p_asset;

  if not found then
    if p_operation <> 'reserve' then
      raise exception using message = 'HYBRID_PUBLICATION_ASSET_NOT_RESERVED', errcode = '22023';
    end if;
    select count(*), coalesce(sum(bytes), 0) into v_count, v_bytes
    from public.hybrid_publication_assets
    where source_organization_id = p_source_organization and artifact_id = p_artifact and publication_id = p_publication;
    if v_count >= 256 or v_bytes + p_bytes > 1073741824 then
      raise exception using message = 'HYBRID_PUBLICATION_ASSET_QUOTA', errcode = '22023';
    end if;
    insert into public.hybrid_publication_assets(
      source_organization_id, artifact_id, publication_id, asset_id, mime, bytes, sha256
    ) values (p_source_organization, p_artifact, p_publication, p_asset, p_mime, p_bytes, p_sha256);
    return 'RESERVED';
  end if;

  if v_mime <> p_mime or v_size <> p_bytes or v_digest <> p_sha256 then
    raise exception using message = 'HYBRID_PUBLICATION_ASSET_CONFLICT', errcode = '23505';
  end if;
  if v_verified_at is not null then
    return 'VERIFIED';
  end if;
  if p_operation = 'confirm' then
    update public.hybrid_publication_assets set verified_at = now()
    where source_organization_id = p_source_organization and artifact_id = p_artifact
      and publication_id = p_publication and asset_id = p_asset;
    return 'VERIFIED';
  end if;
  return 'RESERVED';
end;
$$;

revoke all on function public.stage_hybrid_publication_asset(text, uuid, uuid, text, uuid, uuid, uuid, text, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.stage_hybrid_publication_asset(text, uuid, uuid, text, uuid, uuid, uuid, text, integer, text)
  to service_role;


create or replace function public.hybrid_publication_capabilities(
  p_actor uuid, p_source_organization uuid, p_source_slug text, p_instructor_email text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization uuid;
  v_slug text;
  v_instructors uuid[];
begin
  if exists (
    select 1 from unnest(array[
      'public.receive_hybrid_publication(uuid,uuid,uuid,bigint,uuid,jsonb)',
      'public.stage_hybrid_publication_asset(text,uuid,uuid,text,uuid,uuid,uuid,text,integer,text)',
      'public.decide_hybrid_publication(uuid,uuid,uuid,text)',
      'public.read_hybrid_publication_status(uuid,uuid,uuid,bigint,uuid)',
      'public.list_hybrid_publication_reviews(uuid,uuid)',
      'public.finalize_hybrid_video_session(uuid,jsonb,text,text,text,uuid,uuid,jsonb,text[])',
      'public.activate_hybrid_publication(uuid,uuid,uuid)',
      'public.resolve_hybrid_course_media(uuid,uuid,uuid)'
    ]) as expected(signature)
    cross join lateral (select to_regprocedure(expected.signature) as routine) resolved
    where routine is null or not has_function_privilege('service_role', routine, 'EXECUTE')
      or has_function_privilege('anon', routine, 'EXECUTE')
      or has_function_privilege('authenticated', routine, 'EXECUTE')
  ) or not exists (
    select 1 from storage.buckets where id = 'hybrid-publication-assets'
      and public is false and file_size_limit in (26214400, 268435456)
  ) or not exists (
    select 1 from storage.buckets where id = 'live-studio-assets'
      and public is false and file_size_limit >= 26214400
      and 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' = any(allowed_mime_types)
  ) then
    raise exception using message = 'HYBRID_PUBLICATION_UNAVAILABLE', errcode = '55000';
  end if;

  select academy_organization_id, academy_slug into v_organization, v_slug
  from public.resolve_hybrid_publication_tenant(p_actor, p_source_organization);
  if v_slug is distinct from p_source_slug then
    raise exception using message = 'HYBRID_PUBLICATION_FORBIDDEN', errcode = '42501';
  end if;
  select array_agg(candidate.id) into v_instructors from (
    select u.id from public.organization_users m
    join public.users u on u.id = m.user_id and u.is_banned is not true
    where m.organization_id = v_organization and m.status = 'active'
      and lower(u.email) = p_instructor_email
      and (m.role in ('owner', 'admin') or exists (
        select 1 from public.organization_instructors i
        where i.organization_id = m.organization_id and i.user_id = m.user_id
      ))
    limit 2
  ) candidate;
  if cardinality(v_instructors) is distinct from 1 then
    raise exception using message = 'HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN', errcode = '42501';
  end if;
  return v_instructors[1];
end;
$$;

revoke all on function public.hybrid_publication_capabilities(uuid, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.hybrid_publication_capabilities(uuid, uuid, text, text) to service_role;

create or replace function public.hybrid_publication_large_video_limit()
returns integer language sql stable security definer set search_path = '' as $$
  select b.file_size_limit::integer from storage.buckets b
  where b.id = 'hybrid-publication-assets' and b.public is false and b.file_size_limit = 268435456
$$;

revoke all on function public.hybrid_publication_large_video_limit() from public, anon, authenticated, service_role;
grant execute on function public.hybrid_publication_large_video_limit() to service_role;

commit;
