-- Instancia SOFIA Learning. Requiere In Live (live_sessions, live_workspace_authorize) y el aula de Hub.
-- Aditiva y reejecutable. Calificación 1–5 de cada participante por sesión, enviada desde Hub.
-- Rollback: retirar la operación `rate` del backend; la tabla puede conservarse sin consumidores.
begin;

create table if not exists public.live_session_ratings (
  session_id uuid not null references public.live_sessions(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, user_id)
);
create index if not exists live_session_ratings_recent on public.live_session_ratings(session_id, updated_at desc);
-- Solo el servidor lee y escribe; el instructor recibe agregados anónimos.
alter table public.live_session_ratings enable row level security;
revoke all on public.live_session_ratings from public, anon, authenticated;
grant select, insert, update, delete on public.live_session_ratings to service_role;

-- Reautoriza bajo bloqueo de la sesión: un cambio de audiencia o una cancelación
-- concurrentes no dejan pasar una calificación. Un comentario omitido (null) conserva
-- el anterior; una cadena vacía lo elimina.
create or replace function public.live_rate_session(p_org uuid, p_user uuid, p_session uuid, p_rating integer, p_comment text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  s public.live_sessions;
  capability jsonb;
  clean text;
  saved public.live_session_ratings;
begin
  select * into s from public.live_sessions where id = p_session and organization_id = p_org for share;
  if not found then raise exception 'LIVE_NOT_FOUND'; end if;
  capability := public.live_workspace_authorize(p_org, p_user, p_session);
  if coalesce((capability->>'can_manage')::boolean, false) or s.instructor_id = p_user then raise exception 'RATING_INSTRUCTOR'; end if;
  if s.status = 'cancelled' then raise exception 'RATING_CLOSED'; end if;
  if exists(select 1 from public.live_studio_state st where st.session_id = p_session
    and st.state->'moderation'->'restrictions'->>p_user::text = 'blocked') then raise exception 'LIVE_FORBIDDEN'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'RATING_INVALID'; end if;
  clean := btrim(p_comment);
  if clean is not null and char_length(clean) > 1000 then raise exception 'RATING_INVALID'; end if;

  insert into public.live_session_ratings as r (session_id, user_id, rating, comment)
    values (p_session, p_user, p_rating, nullif(clean, ''))
  on conflict (session_id, user_id) do update set
    rating = excluded.rating,
    comment = case when clean is null then r.comment else nullif(clean, '') end,
    updated_at = now()
  returning * into saved;
  return jsonb_build_object('rating', saved.rating, 'comment', saved.comment, 'updated_at', saved.updated_at);
end $$;
revoke all on function public.live_rate_session(uuid, uuid, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.live_rate_session(uuid, uuid, uuid, integer, text) to service_role;

commit;
