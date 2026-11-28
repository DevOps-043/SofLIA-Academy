-- SofLIA Academy. Revisa el contrato completo antes de anunciar capacidad v2.
-- Actualiza la función publicada sin tocar cursos, revisiones ni archivos.
begin;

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
      and public is false and file_size_limit = 26214400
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

commit;
