
-- Aplicar antes de publicar los handlers de expulsión.
-- Reversión: desplegar primero la contención. Mantener el historial de salidas
-- y restaurar accesos individualmente con autorización si corresponde.

-- Se aplica también a las rutas de suspensión y cambio de rol.
create or replace function public.keep_last_active_organization_owner()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.role = 'owner' and old.status = 'active' then
    if tg_op = 'UPDATE' and new.role = 'owner' and new.status = 'active' then
      return new;
    end if;
    -- Si se elimina la empresa, se permite la limpieza en cascada.
    perform id from public.organizations where id = old.organization_id for update;
    if found then
      perform id from public.organization_users
      where organization_id = old.organization_id and id <> old.id
        and role = 'owner' and status = 'active'
      order by id for share;
      if not found then
        raise exception 'LAST_ACTIVE_OWNER' using errcode = '23514';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.keep_last_active_organization_owner()
  from public, anon, authenticated;

drop trigger if exists organization_users_keep_active_owner on public.organization_users;
create trigger organization_users_keep_active_owner
before update of role, status or delete on public.organization_users
for each row execute function public.keep_last_active_organization_owner();

create or replace function public.remove_organization_membership(
  p_actor_id uuid, p_organization_id uuid, p_user_id uuid
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  actor public.users%rowtype;
  target_email text;
  target public.organization_users%rowtype;
  actor_role text;
begin
  if p_actor_id = p_user_id then
    return 'FORBIDDEN';
  end if;

  -- Orden compatible con la aprobación de solicitudes.
  perform id from public.users where id in (p_actor_id, p_user_id)
  order by id for update;

  select * into actor from public.users where id = p_actor_id;
  if not found or actor.is_banned is true then
    return 'FORBIDDEN';
  end if;

  perform id from public.organizations where id = p_organization_id for update;
  if not found then
    return 'MEMBER_NOT_FOUND';
  end if;

  if lower(btrim(coalesce(actor.platform_role, ''))) = 'administrador' then
    actor_role := 'platform';
  else
    select role into actor_role from public.organization_users
    where organization_id = p_organization_id and user_id = p_actor_id
      and role in ('owner', 'admin') and status = 'active'
    for share;
    if not found then
      return 'FORBIDDEN';
    end if;
  end if;

  select * into target from public.organization_users
  where organization_id = p_organization_id and user_id = p_user_id for update;
  if not found then
    return 'MEMBER_NOT_FOUND';
  end if;

  -- Mantener la jerarquía de autorización del panel administrativo.
  if (actor_role <> 'platform' and target.role = 'owner')
    or (actor_role = 'admin' and target.role is distinct from 'member') then
    return 'FORBIDDEN';
  end if;
  if target.status = 'removed' then
    return 'OK';
  end if;
  if target.role = 'owner' and target.status = 'active' and not exists (
    select 1 from public.organization_users
    where organization_id = p_organization_id and user_id <> p_user_id
      and role = 'owner' and status = 'active'
  ) then
    return 'LAST_ACTIVE_OWNER';
  end if;

  update public.organization_users
  set status = 'removed', region_id = null, zone_id = null, team_id = null,
      hierarchy_scope = null, updated_at = now()
  where id = target.id;

  delete from public.organization_node_users member
  using public.organization_nodes node
  where member.node_id = node.id and node.organization_id = p_organization_id
    and member.user_id = p_user_id;

  update public.organization_nodes set manager_id = null
  where organization_id = p_organization_id and manager_id = p_user_id;
  update public.organization_regions set manager_id = null
  where organization_id = p_organization_id and manager_id = p_user_id;
  update public.organization_zones set manager_id = null
  where organization_id = p_organization_id and manager_id = p_user_id;
  update public.organization_teams set leader_id = null
  where organization_id = p_organization_id and leader_id = p_user_id;
  update public.work_teams set team_leader_id = null
  where organization_id = p_organization_id and team_leader_id = p_user_id;

  delete from public.work_team_members member
  using public.work_teams team
  where member.team_id = team.team_id and team.organization_id = p_organization_id
    and member.user_id = p_user_id;

  delete from public.organization_instructors
  where organization_id = p_organization_id and user_id = p_user_id;

  update public.organization_course_assignments set status = 'cancelled', updated_at = now()
  where organization_id = p_organization_id and user_id = p_user_id
    and coalesce(status, 'assigned') not in ('cancelled', 'completed');
  update public.user_learning_path_assignments set status = 'revoked', updated_at = now()
  where organization_id = p_organization_id and user_id = p_user_id and status = 'assigned';

  update public.organization_join_requests
  set status = 'rejected', reviewed_by = p_actor_id, reviewed_at = now(), updated_at = now()
  where organization_id = p_organization_id and user_id = p_user_id and status = 'pending';

  select email into target_email from public.users where id = p_user_id;
  update public.user_invitations set status = 'revoked'
  where organization_id = p_organization_id and lower(email) = lower(target_email)
    and status = 'pending';

  insert into public.security_audit_log (
    actor_id, actor_role, action, resource_type, resource_id, org_id, result
  ) values (
    p_actor_id, actor_role, 'organization.membership_removed',
    'organization_user', target.id::text, p_organization_id, 'success'
  );
  return 'OK';
end;
$$;

revoke all on function public.remove_organization_membership(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.remove_organization_membership(uuid, uuid, uuid) to service_role;
