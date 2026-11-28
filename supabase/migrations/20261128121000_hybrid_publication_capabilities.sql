-- SofLIA Academy. Requiere el receptor y la aprobación v2.
-- Consulta de capacidad sin escrituras. Para revertir, retirar el llamador.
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
  if to_regprocedure('public.decide_hybrid_publication(uuid,uuid,uuid,text)') is null
    or to_regprocedure('public.read_hybrid_publication_status(uuid,uuid,uuid,bigint,uuid)') is null
    or to_regprocedure('public.list_hybrid_publication_reviews(uuid,uuid)') is null
    or to_regprocedure('public.finalize_hybrid_video_session(uuid,jsonb,text,text,text,uuid,uuid,jsonb,text[])') is null
    or to_regprocedure('public.activate_hybrid_publication(uuid,uuid,uuid)') is null
    or to_regprocedure('public.resolve_hybrid_course_media(uuid,uuid,uuid)') is null then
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
