-- SOFIA Learning. Bandeja de propuestas de Architect. Requiere organizations y users.
-- Una revisión por docente, curso de origen y organización. Solo servicio autenticado.
begin;
create table if not exists public.live_agenda_proposals (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  instructor_id uuid not null references public.users(id) on delete cascade,
  artifact_id uuid not null,
  revision integer not null check (revision > 0),
  title text not null check (char_length(title) between 1 and 160),
  agenda jsonb not null check (jsonb_typeof(agenda->'sessions') = 'array'
    and jsonb_array_length(agenda->'sessions') between 1 and 24 and octet_length(agenda::text) <= 300000),
  updated_at timestamptz not null default now(),
  primary key (organization_id, instructor_id, artifact_id)
);
alter table public.live_agenda_proposals enable row level security;
revoke all on public.live_agenda_proposals from public, anon, authenticated;
grant select, insert, update on public.live_agenda_proposals to service_role;
create index if not exists live_agenda_recent on public.live_agenda_proposals
  (organization_id, instructor_id, updated_at desc, artifact_id);

create or replace function public.check_live_agenda_revision()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.revision < old.revision or
    (new.revision = old.revision and (new.agenda, new.title) is distinct from (old.agenda, old.title))
    then raise exception 'LIVE_AGENDA_STALE'; end if;
  new.updated_at := case when new.revision > old.revision then now() else old.updated_at end;
  return new;
end $$;
revoke all on function public.check_live_agenda_revision() from public, anon, authenticated;
drop trigger if exists check_live_agenda_revision on public.live_agenda_proposals;
create trigger check_live_agenda_revision before update on public.live_agenda_proposals
for each row execute function public.check_live_agenda_revision();
commit;
-- Reversión sin pérdida: retirar primero las rutas y conservar la tabla privada.
