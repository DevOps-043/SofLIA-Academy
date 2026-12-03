
-- El nuevo RPC sustituye el motor anterior, que borraba historial
-- y deshabilitaba disparadores. Para revertir, pausar la cola y el endpoint
-- administrativo antes de cambiar el RPC. Los datos ya borrados no se recrean
-- mediante una reversión de código.

alter table public.privacy_deletion_requests
  add column if not exists next_attempt_at timestamptz not null default now();

alter table public.user_attempt_unlocks alter column granted_by drop not null;
alter table public.live_scheduling_requests alter column user_id drop not null;

create or replace function private.erase_academy_user_data(target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  dependency record;
  has_reference boolean;
  erased_count integer;
begin
  perform id from public.users where id = target_user_id for update;

  if exists (select 1 from public.live_sessions where instructor_id = target_user_id)
    or exists (select 1 from public.courses where instructor_id = target_user_id)
    or exists (select 1 from public.course_lessons where instructor_id = target_user_id) then
    raise exception 'INSTRUCTOR_REASSIGNMENT_REQUIRED' using errcode = '23514';
  end if;

  -- Desvincula el actor de decisiones de grabación, conservando el evento.
  update public.live_recording_audit set actor_id = null where actor_id = target_user_id;
  update public.live_recording_preferences set actor_id = null where actor_id = target_user_id;

  update public.user_attempt_unlocks set granted_by = null, reason = null
  where granted_by = target_user_id;
  update public.live_scheduling_requests set user_id = null
  where user_id = target_user_id and state in ('completed', 'failed');

  -- Los mensajes son datos privados o contenido aportado por el titular.
  delete from public.live_private_messages where user_id = target_user_id;
  update public.live_messages
  set user_id = null, author_name = 'Cuenta eliminada', content = '[Contenido retirado]'
  where user_id = target_user_id;

  delete from public.notification_email_queue where user_id = target_user_id;
  delete from public.notification_push_subscriptions where user_id = target_user_id;
  delete from public.user_notification_preferences where user_id = target_user_id;
  delete from public.user_notifications where user_id = target_user_id;
  delete from public.password_reset_tokens where user_id = target_user_id;
  delete from public.refresh_tokens where user_id = target_user_id;
  delete from public.user_session where user_id = target_user_id;
  delete from public.oauth_accounts where user_id = target_user_id;
  delete from public.organization_instructors where user_id = target_user_id;
  delete from public.organization_users where user_id = target_user_id;

  -- Una relación sin tratamiento explícito detiene la transacción incluso
  -- cuando su FK original aplicaría CASCADE o SET NULL automáticamente.
  for dependency in
    select fk.oid, fk.conname, fk.conrelid::regclass as relation, fk.confrelid::regclass as referenced,
      array_agg(source_column.attname order by key_column.ordinality) as source_columns,
      array_agg(target_column.attname order by key_column.ordinality) as target_columns
    from pg_constraint fk
    cross join lateral unnest(fk.conkey, fk.confkey) with ordinality
      as key_column(source_attnum, target_attnum, ordinality)
    join pg_attribute source_column
      on source_column.attrelid = fk.conrelid and source_column.attnum = key_column.source_attnum
    join pg_attribute target_column
      on target_column.attrelid = fk.confrelid and target_column.attnum = key_column.target_attnum
    where fk.contype = 'f'
      and fk.confrelid in ('public.users'::regclass, 'auth.users'::regclass)
      and not (fk.conrelid = 'public.users'::regclass and fk.confrelid = 'auth.users'::regclass)
    group by fk.oid, fk.conname, fk.conrelid, fk.confrelid
  loop
    -- La solicitud se conserva y mantiene su identificador de sujeto durante
    -- la verificación de Auth. Su FK de perfil ya está definida con SET NULL.
    if dependency.relation = 'public.privacy_deletion_requests'::regclass
      and dependency.conname = 'privacy_deletion_requests_user_id_fkey' then
      continue;
    end if;

    -- Supabase Auth gestiona estos registros al completar su propia baja.
    if dependency.referenced = 'auth.users'::regclass and (
      dependency.relation::text like 'auth.%'
      or dependency.relation::text in (
        'public.desktop_sso_tickets', 'public.mfa_totp_factors', 'public.user_favorite_tools'
      )
    ) then
      continue;
    end if;

    if dependency.target_columns <> array['id']::name[] then
      raise exception 'UNCLASSIFIED_USER_REFERENCE' using
        errcode = '23503', constraint = dependency.conname, detail = dependency.conname;
    end if;

    execute format('select exists (select 1 from %s where %I = $1)',
      dependency.relation, dependency.source_columns[1])
      into has_reference using target_user_id;

    if has_reference then
      raise exception 'UNCLASSIFIED_USER_REFERENCE' using
        errcode = '23503', constraint = dependency.conname, detail = dependency.conname;
    end if;
  end loop;

  delete from public.users where id = target_user_id;
  get diagnostics erased_count = row_count;
  return jsonb_build_object('user_deleted', erased_count = 1);
end;
$$;

revoke all on function private.erase_academy_user_data(uuid) from public, anon, authenticated;
grant execute on function private.erase_academy_user_data(uuid) to service_role;

create or replace function public.erase_academy_user_data(target_user_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.erase_academy_user_data(target_user_id)
$$;

revoke all on function public.erase_academy_user_data(uuid) from public, anon, authenticated;
grant execute on function public.erase_academy_user_data(uuid) to service_role;
