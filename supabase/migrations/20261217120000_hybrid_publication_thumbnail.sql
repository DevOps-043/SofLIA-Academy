-- SOFIA Academy. Requiere el puente híbrido y courses.thumbnail_url.
-- Solo proyecta decisiones nuevas. Reejecutar no modifica datos.
begin;

create or replace function public.apply_hybrid_publication_thumbnail()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_thumbnail text;
  v_course uuid;
  v_org uuid;
begin
  select r.payload #>> '{course,thumbnail_url}', a.course_id, a.organization_id
    into v_thumbnail, v_course, v_org
  from public.hybrid_publication_revisions r
  join public.hybrid_publication_artifacts a using (source_organization_id, artifact_id)
  where r.source_organization_id = new.source_organization_id
    and r.artifact_id = new.artifact_id and r.revision = new.revision;

  -- Una revisión sin portada conserva la disponible.
  if v_thumbnail is null then
    return new;
  end if;

  if length(v_thumbnail) > 512 or v_thumbnail !~ (
    '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/thumbnails/organizations/'
    || new.source_organization_id || '/artifacts/' || new.artifact_id
    || '/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(jpg|png|webp|gif)$'
  ) then
    raise exception using message = 'HYBRID_PUBLICATION_THUMBNAIL_INVALID', errcode = '22023';
  end if;

  update public.courses set thumbnail_url = v_thumbnail
  where id = v_course and hybrid_organization_id = v_org;
  if not found then
    raise exception using message = 'HYBRID_PUBLICATION_COURSE_UNAVAILABLE', errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.apply_hybrid_publication_thumbnail() from public, anon, authenticated, service_role;

drop trigger if exists hybrid_publication_thumbnail on public.hybrid_publication_decisions;
create trigger hybrid_publication_thumbnail after insert on public.hybrid_publication_decisions
  for each row when (new.status = 'APPROVED') execute function public.apply_hybrid_publication_thumbnail();

create or replace function public.hybrid_publication_thumbnail_ready()
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = 'public.hybrid_publication_decisions'::regclass
      and tgname = 'hybrid_publication_thumbnail' and tgenabled in ('O', 'A')
  );
$$;
revoke all on function public.hybrid_publication_thumbnail_ready() from public, anon, authenticated, service_role;
grant execute on function public.hybrid_publication_thumbnail_ready() to service_role;

commit;
