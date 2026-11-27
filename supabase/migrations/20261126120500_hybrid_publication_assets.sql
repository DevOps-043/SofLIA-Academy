-- SOFIA Academy. Requiere el almacenamiento del puente y Supabase Storage.
-- Custodia privada. Revertir el llamador conserva reservas y archivos.
begin;

do $$
declare
  v_mimes text[] := array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'
  ];
begin
  insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('hybrid-publication-assets', 'hybrid-publication-assets', false, 26214400, v_mimes)
  on conflict (id) do nothing;

  if not exists (
    select 1 from storage.buckets where id = 'hybrid-publication-assets'
      and public is false and file_size_limit = 26214400
      and allowed_mime_types @> v_mimes and allowed_mime_types <@ v_mimes
  ) or not exists (
    select 1 from pg_catalog.pg_class where oid = 'storage.objects'::regclass and relrowsecurity
  ) then
    raise exception 'Configuración insegura del bucket de publicación híbrida';
  end if;
end;
$$;

drop policy if exists hybrid_publication_assets_private on storage.objects;
create policy hybrid_publication_assets_private on storage.objects as restrictive
  for all to anon, authenticated using (bucket_id <> 'hybrid-publication-assets')
  with check (bucket_id <> 'hybrid-publication-assets');

create table if not exists public.hybrid_publication_assets (
  source_organization_id uuid not null references public.hybrid_publication_organizations(source_organization_id),
  artifact_id uuid not null,
  publication_id uuid not null,
  asset_id uuid not null,
  mime text not null check (mime in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'
  )),
  bytes integer not null check (bytes between 1 and 26214400),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  reserved_at timestamptz not null default now(),
  verified_at timestamptz,
  primary key (source_organization_id, artifact_id, publication_id, asset_id)
);

alter table public.hybrid_publication_assets enable row level security;
revoke all on public.hybrid_publication_assets from public, anon, authenticated, service_role;
grant select on public.hybrid_publication_assets to service_role;

-- La autoridad viene de un vínculo administrado y la membresía vigente de Academy.
create or replace function public.resolve_hybrid_publication_tenant(p_actor uuid, p_source_organization uuid)
returns table (academy_organization_id uuid, academy_slug text)
language plpgsql
set search_path = ''
as $$
begin
  return query
  select mapping.organization_id, org.slug::text
  from public.hybrid_publication_organizations mapping
  join public.organizations org on org.id = mapping.organization_id and org.is_active
  join public.organization_users membership on membership.organization_id = org.id
    and membership.user_id = p_actor and membership.status = 'active' and membership.role in ('owner', 'admin')
  join public.users actor on actor.id = membership.user_id and actor.is_banned is not true
  where mapping.source_organization_id = p_source_organization
  for share of mapping, org, membership, actor;
  if not found then
    raise exception using message = 'HYBRID_PUBLICATION_FORBIDDEN', errcode = '42501';
  end if;
end;
$$;
revoke all on function public.resolve_hybrid_publication_tenant(uuid, uuid)
  from public, anon, authenticated, service_role;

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
    or p_mime is null or p_bytes is null or p_bytes not between 1 and 26214400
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
    if v_count >= 256 or v_bytes + p_bytes > 262144000 then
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

commit;
