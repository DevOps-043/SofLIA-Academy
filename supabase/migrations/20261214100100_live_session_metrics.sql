-- Instancia SOFIA Learning. Requiere el aula de Hub (live_studio_state, live_studio_runtime) y
-- 20261214100000_live_session_ratings.sql. Aditiva y reejecutable; no modifica live_studio_commit.
-- Rollback: retirar consumidores, borrar los triggers live_studio_chat_capture_* y conservar o
-- eliminar las tablas nuevas. live_attendance.present_seconds puede quedarse (default 0).
begin;

-- ─── Asistencia ────────────────────────────────────────────────────────────
-- live_attendance existía sin escritor; ahora la alimenta la presencia del aula.
alter table public.live_attendance add column if not exists present_seconds integer not null default 0;
do $$ begin
  if not exists(select 1 from pg_constraint where conname = 'live_attendance_present_seconds_check') then
    alter table public.live_attendance add constraint live_attendance_present_seconds_check check (present_seconds >= 0);
  end if;
  -- Con filas reales, la FK sin acción bloquearía delete_user_cascade: la asistencia se borra con la cuenta.
  if exists(select 1 from pg_constraint where conname = 'live_attendance_user_id_fkey' and confdeltype <> 'c') then
    alter table public.live_attendance drop constraint live_attendance_user_id_fkey;
  end if;
  if not exists(select 1 from pg_constraint where conname = 'live_attendance_user_id_fkey') then
    alter table public.live_attendance add constraint live_attendance_user_id_fkey foreign key (user_id) references public.users(id) on delete cascade;
  end if;
end $$;

-- Un único agregado por sesión, sin datos personales.
create table if not exists public.live_session_presence_peaks (
  session_id uuid primary key references public.live_sessions(id) on delete cascade,
  peak_connected integer not null check (peak_connected between 0 and 500),
  peak_at timestamptz not null
);
alter table public.live_session_presence_peaks enable row level security;
revoke all on public.live_session_presence_peaks from public, anon, authenticated;
grant select, insert, update, delete on public.live_session_presence_peaks to service_role;

-- El servidor la invoca tras confirmar la presencia de un participante. Solo acumula
-- tiempo entre latidos cercanos (<= 120 s) para no contar ausencias como permanencia.
create or replace function public.live_studio_mark_attendance(p_org uuid, p_user uuid, p_session uuid, p_connected integer)
returns void language plpgsql security invoker set search_path = '' as $$
declare stamp timestamptz := clock_timestamp(); s public.live_sessions;
begin
  if p_connected is null or p_connected not between 0 and 500 then raise exception 'ATTENDANCE_INVALID'; end if;
  select * into s from public.live_sessions where id = p_session and organization_id = p_org;
  if not found then raise exception 'LIVE_NOT_FOUND'; end if;
  -- Solo cuenta la clase en curso o su ventana prevista, no visitas al aula días antes o después.
  if not (s.status = 'live' or (s.status = 'scheduled'
    and stamp between s.starts_at - interval '30 minutes' and s.starts_at + make_interval(mins => s.duration_minutes) + interval '3 hours')) then
    return;
  end if;
  insert into public.live_attendance as a (session_id, user_id, joined_at, last_seen_at, present_seconds)
    values (p_session, p_user, stamp, stamp, 0)
  on conflict (session_id, user_id) do update set
    present_seconds = a.present_seconds + case
      when a.last_seen_at <= stamp and a.last_seen_at > stamp - interval '120 seconds'
        then floor(extract(epoch from stamp - a.last_seen_at))::integer
      else 0 end,
    last_seen_at = greatest(a.last_seen_at, stamp);
  insert into public.live_session_presence_peaks as p (session_id, peak_connected, peak_at)
    values (p_session, p_connected, stamp)
  on conflict (session_id) do update set peak_connected = excluded.peak_connected, peak_at = excluded.peak_at
    where p.peak_connected < excluded.peak_connected;
end $$;
revoke all on function public.live_studio_mark_attendance(uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.live_studio_mark_attendance(uuid, uuid, uuid, integer) to service_role;

-- ─── Historial completo del chat ───────────────────────────────────────────
-- El estado del aula retiene 100 mensajes. Un trigger en la misma transacción del commit
-- copia cada mensaje nuevo; si la copia falla, el commit del chat continúa sin ella.
create table if not exists public.live_studio_chat_log (
  session_id uuid not null references public.live_sessions(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  message_id uuid not null,
  instructor boolean not null default false,
  question boolean not null default false,
  room_id uuid,
  content text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null,
  primary key (session_id, user_id, message_id)
);
create index if not exists live_studio_chat_log_session_time on public.live_studio_chat_log(session_id, created_at desc);
alter table public.live_studio_chat_log enable row level security;
revoke all on public.live_studio_chat_log from public, anon, authenticated;
grant select, insert, update, delete on public.live_studio_chat_log to service_role;

create or replace function private.live_studio_chat_capture()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare previous jsonb := '[]'::jsonb;
begin
  if tg_op = 'UPDATE' and jsonb_typeof(old.state->'messages') = 'array' then previous := old.state->'messages'; end if;
  begin
    insert into public.live_studio_chat_log(session_id, user_id, message_id, instructor, question, room_id, content, created_at)
    select new.session_id, (m->>'user_id')::uuid, (m->>'id')::uuid,
      coalesce((m->>'instructor')::boolean, false), coalesce((m->>'question')::boolean, false),
      (m->>'room_id')::uuid, m->>'content', coalesce((m->>'created_at')::timestamptz, now())
    from jsonb_array_elements(case when jsonb_typeof(new.state->'messages') = 'array' then new.state->'messages' else '[]'::jsonb end) m
    where not exists(select 1 from jsonb_array_elements(previous) o where o->>'id' = m->>'id' and o->>'user_id' = m->>'user_id')
      and char_length(m->>'content') between 1 and 2000
      and exists(select 1 from public.users u where u.id = (m->>'user_id')::uuid)
    on conflict (session_id, user_id, message_id) do nothing;
  exception when others then
    raise warning 'live_studio_chat_capture omitido: %', sqlstate;
  end;
  return null;
end $$;
revoke all on function private.live_studio_chat_capture() from public, anon, authenticated;

drop trigger if exists live_studio_chat_capture_insert on public.live_studio_state;
create trigger live_studio_chat_capture_insert after insert on public.live_studio_state
  for each row execute function private.live_studio_chat_capture();
drop trigger if exists live_studio_chat_capture_update on public.live_studio_state;
-- Los latidos de presencia no cambian mensajes: el WHEN evita trabajo en ellos.
create trigger live_studio_chat_capture_update after update of state on public.live_studio_state
  for each row when (old.state->'messages' is distinct from new.state->'messages')
  execute function private.live_studio_chat_capture();

-- ─── Consultas privadas a SofLIA ───────────────────────────────────────────
-- Solo para métricas agregadas y anónimas. user_id existe para contar personas distintas
-- y para la retención; nunca se expone al instructor.
create table if not exists public.live_studio_private_tutor_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.live_sessions(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 2000),
  answer_chars integer not null check (answer_chars between 0 and 1800),
  practice_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists live_studio_private_tutor_turns_session on public.live_studio_private_tutor_turns(session_id, created_at desc);
alter table public.live_studio_private_tutor_turns enable row level security;
revoke all on public.live_studio_private_tutor_turns from public, anon, authenticated;
grant select, insert, delete on public.live_studio_private_tutor_turns to service_role;

-- ─── Recomendaciones generadas ─────────────────────────────────────────────
create table if not exists public.live_session_metric_insights (
  session_id uuid primary key references public.live_sessions(id) on delete cascade,
  insights jsonb not null check (jsonb_typeof(insights) = 'object' and octet_length(insights::text) <= 65536),
  model text check (model is null or char_length(model) <= 200),
  locale text not null default 'es' check (locale in ('es', 'en', 'pt')),
  generated_by uuid references public.users(id) on delete set null,
  generated_at timestamptz not null default now()
);
alter table public.live_session_metric_insights enable row level security;
revoke all on public.live_session_metric_insights from public, anon, authenticated;
grant select, insert, update, delete on public.live_session_metric_insights to service_role;

-- ─── Retención ─────────────────────────────────────────────────────────────
-- Misma ventana que el estado del aula (live_studio_purge): sesiones cerradas cuyo inicio
-- supera retention_days. Las calificaciones conservan la nota y pierden el comentario.
create or replace function public.live_session_metrics_purge()
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.live_studio_chat_log c using public.live_sessions ls
    where c.session_id = ls.id and ls.status in ('ended', 'cancelled')
      and ls.starts_at < now() - make_interval(days => coalesce((select retention_days from public.live_workspace_policies where organization_id = ls.organization_id), 30));
  delete from public.live_studio_private_tutor_turns t using public.live_sessions ls
    where t.session_id = ls.id and ls.status in ('ended', 'cancelled')
      and ls.starts_at < now() - make_interval(days => coalesce((select retention_days from public.live_workspace_policies where organization_id = ls.organization_id), 30));
  delete from public.live_session_metric_insights i using public.live_sessions ls
    where i.session_id = ls.id and ls.status in ('ended', 'cancelled')
      and ls.starts_at < now() - make_interval(days => coalesce((select retention_days from public.live_workspace_policies where organization_id = ls.organization_id), 30));
  update public.live_session_ratings r set comment = null from public.live_sessions ls
    where r.session_id = ls.id and r.comment is not null and ls.status in ('ended', 'cancelled')
      and ls.starts_at < now() - make_interval(days => coalesce((select retention_days from public.live_workspace_policies where organization_id = ls.organization_id), 30));
end $$;
revoke all on function public.live_session_metrics_purge() from public, anon, authenticated;
grant execute on function public.live_session_metrics_purge() to service_role;

commit;
