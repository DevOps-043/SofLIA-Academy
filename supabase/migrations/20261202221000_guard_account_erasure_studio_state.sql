-- SOFIA Learning. Requiere live_studio_state y el flujo vigente de baja.
-- Detiene el DELETE del perfil si Studio conserva un vínculo estructurado con
-- su UUID. Preserva el material publicado mientras se define su desvinculación.
-- Reversión: retirar el trigger antes de retirar la función privada.

begin;

create or replace function private.guard_erasure_studio_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  participant jsonb := jsonb_build_array(jsonb_build_object('user_id', old.id));
  room_membership jsonb := jsonb_build_array(
    jsonb_build_object('user_ids', jsonb_build_array(old.id))
  );
begin
  -- Las claves del JSON no aparecen en el inventario de claves foráneas.
  if exists (
    select 1
    from public.live_studio_state snapshot
    where snapshot.state @> jsonb_build_object('messages', participant)
      or snapshot.state @> jsonb_build_object('members', participant)
      or snapshot.state @> jsonb_build_object('answers', participant)
      or snapshot.state @> jsonb_build_object('submissions', participant)
      or snapshot.state @> jsonb_build_object('reaction_events', participant)
      or snapshot.state @> jsonb_build_object('rooms', room_membership)
      or (snapshot.state -> 'moderation' -> 'restrictions') ? old.id::text
      or (snapshot.state -> 'participation') ? old.id::text
  ) then
    raise exception 'UNCLASSIFIED_USER_REFERENCE'
      using errcode = '23503', detail = 'live_studio_state.state';
  end if;

  return old;
end;
$$;

revoke all on function private.guard_erasure_studio_state() from public, anon, authenticated;

drop trigger if exists users_guard_erasure_studio_state on public.users;
create trigger users_guard_erasure_studio_state
before delete on public.users
for each row execute function private.guard_erasure_studio_state();

commit;
