
-- Aplicar antes de publicar las rutas que usan estos RPC.
-- Reversión: mantener los RPC mientras existan rutas que los usen. Retirarlos
-- tras revertir la aplicación. Las solicitudes y membresías se conservan.

create or replace function public.submit_organization_join_request(
  p_user_id uuid, p_slug text, p_message text, p_job_title text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  applicant public.users%rowtype;
  target_org public.organizations%rowtype;
  membership_status text;
  pending_org uuid;
begin
  -- Serializa solicitudes y revisiones para la misma identidad.
  select * into applicant from public.users where id = p_user_id for update;
  if not found or applicant.is_banned is true then
    return jsonb_build_object('code', 'FORBIDDEN');
  end if;

  if exists (
    select 1 from public.organization_users
    where user_id = p_user_id and role = 'owner' and status = 'active'
  ) then
    return jsonb_build_object('code', 'ALREADY_OWNS_ORG');
  end if;

  select * into target_org from public.organizations
  where slug = lower(btrim(p_slug)) and is_active is true;
  if not found then
    return jsonb_build_object('code', 'ORG_NOT_FOUND');
  end if;

  select status into membership_status from public.organization_users
  where organization_id = target_org.id and user_id = p_user_id;

  if membership_status = 'active' then
    return jsonb_build_object('code', 'ALREADY_MEMBER');
  end if;
  if membership_status = 'suspended' then
    return jsonb_build_object('code', 'MEMBERSHIP_SUSPENDED');
  end if;
  if lower(coalesce(applicant.platform_role, '')) <> 'usuario'
    and not (
      lower(coalesce(applicant.platform_role, '')) in ('business', 'business user')
      and (
        membership_status is not distinct from 'removed'
        or not exists (
          select 1 from public.organization_users
          where user_id = p_user_id and status = 'active'
        )
      )
    ) then
    return jsonb_build_object('code', 'INVALID_FLOW');
  end if;

  select organization_id into pending_org from public.organization_join_requests
  where user_id = p_user_id and status = 'pending'
  order by created_at, id
  limit 1;
  if found then
    return jsonb_build_object('code', case when pending_org = target_org.id
      then 'JOIN_REQUEST_PENDING' else 'JOIN_REQUEST_OTHER_PENDING' end);
  end if;

  -- Una solicitud nueva conserva el historial de las decisiones anteriores.
  insert into public.organization_join_requests (
    user_id, organization_id, status, message, job_title
  ) values (
    p_user_id, target_org.id, 'pending', nullif(p_message, ''), nullif(p_job_title, '')
  );

  return jsonb_build_object('code', 'OK', 'organizationName', target_org.name);
end;
$$;

create or replace function public.review_organization_join_request(
  p_actor_id uuid, p_organization_id uuid, p_request_id uuid, p_action text
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  applicant_id uuid;
  request_row public.organization_join_requests%rowtype;
  actor public.users%rowtype;
  next_status text;
  membership_status text;
begin
  if p_action is null or p_action not in ('approve', 'reject') then
    return 'INVALID_ACTION';
  end if;

  select user_id into applicant_id from public.organization_join_requests
  where id = p_request_id and organization_id = p_organization_id;
  if not found then
    return 'JOIN_REQUEST_NOT_FOUND';
  end if;

  -- Mismo orden que el alta. Bloquear ambas identidades en orden estable.
  perform id from public.users
  where id in (p_actor_id, applicant_id)
  order by id for update;

  select * into actor from public.users where id = p_actor_id;
  if not found or actor.is_banned is true then
    return 'FORBIDDEN';
  end if;
  if lower(btrim(coalesce(actor.platform_role, ''))) <> 'administrador' then
    perform id from public.organization_users
    where organization_id = p_organization_id and user_id = p_actor_id
      and role in ('admin', 'owner') and status = 'active'
    for share;
    if not found then
      return 'FORBIDDEN';
    end if;
  end if;

  perform id from public.organizations
  where id = p_organization_id and is_active is true for share;
  if not found then
    return 'ORG_NOT_FOUND';
  end if;

  select * into request_row from public.organization_join_requests
  where id = p_request_id and organization_id = p_organization_id for update;
  if not found then
    return 'JOIN_REQUEST_NOT_FOUND';
  end if;

  next_status := case when p_action = 'approve' then 'approved' else 'rejected' end;
  if request_row.status = next_status then
    return 'OK';
  end if;
  if request_row.status <> 'pending' then
    return 'JOIN_REQUEST_ALREADY_PROCESSED';
  end if;

  if p_action = 'approve' then
    perform id from public.users where id = applicant_id and is_banned is not true;
    if not found then
      return 'APPLICANT_UNAVAILABLE';
    end if;

    insert into public.organization_users as membership (
      organization_id, user_id, role, status, job_title, joined_at
    ) values (
      p_organization_id, applicant_id, 'member', 'active', request_row.job_title, now()
    )
    on conflict (organization_id, user_id) do update
      set role = 'member', status = 'active', job_title = excluded.job_title,
          joined_at = now(), updated_at = now()
      where membership.status in ('removed', 'invited');

    if not found then
      select status into membership_status from public.organization_users
      where organization_id = p_organization_id and user_id = applicant_id;
      if membership_status is distinct from 'active' then
        return 'MEMBERSHIP_SUSPENDED';
      end if;
    end if;

    update public.users set platform_role = 'Business'
    where id = applicant_id and lower(platform_role) = 'usuario';
  end if;

  update public.organization_join_requests
  set status = next_status, reviewed_by = p_actor_id, reviewed_at = now(), updated_at = now()
  where id = p_request_id;

  return 'OK';
end;
$$;

-- Las escrituras de solicitud pasan por los RPC o un servicio autorizado.
revoke insert, update, delete, truncate on table public.organization_join_requests
  from public, anon, authenticated;

revoke all on function public.submit_organization_join_request(uuid, text, text, text)
  from public, anon, authenticated;
revoke all on function public.review_organization_join_request(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.submit_organization_join_request(uuid, text, text, text)
  to service_role;
grant execute on function public.review_organization_join_request(uuid, uuid, uuid, text)
  to service_role;
