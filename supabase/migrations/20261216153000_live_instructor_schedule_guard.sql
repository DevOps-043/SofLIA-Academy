-- SOFIA Learning. Requiere live_sessions y su índice por instructor y organización.
-- Solo controla nuevas reservas y cambios de horario. No altera sesiones históricas ni RLS.
begin;
create or replace function public.guard_live_instructor_schedule()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.status not in ('scheduled', 'live') then return new; end if;
  if tg_op = 'UPDATE' and old.status in ('scheduled', 'live')
    and (old.organization_id, old.instructor_id, old.starts_at, old.duration_minutes)
      = (new.organization_id, new.instructor_id, new.starts_at, new.duration_minutes)
    then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text || ':' || new.instructor_id::text, 0));
  if exists (
    select 1 from public.live_sessions s where s.organization_id = new.organization_id
      and s.instructor_id = new.instructor_id and s.status in ('scheduled','live') and s.id <> new.id
      and s.starts_at < new.starts_at + make_interval(mins => new.duration_minutes)
      and s.starts_at + make_interval(mins => s.duration_minutes) > new.starts_at
  ) then raise exception 'LIVE_INSTRUCTOR_CONFLICT' using errcode = '23P01'; end if;
  return new;
end $$;
revoke all on function public.guard_live_instructor_schedule() from public, anon, authenticated;
drop trigger if exists guard_live_instructor_schedule on public.live_sessions;
create trigger guard_live_instructor_schedule before insert or update of instructor_id, organization_id, starts_at, duration_minutes, status
on public.live_sessions for each row execute function public.guard_live_instructor_schedule();
commit;
-- Reversión: retirar primero el trigger y después su función. No se borran reservas.
