-- SOFIA / Academy. Requiere Video SDK, estudio, reutilización híbrida y audiencias.
-- Ordenada después de 20261213011855_hybrid_preparation_after_insert.
-- Reejecutable; no modifica sesiones históricas. Aplicar antes de la aplicación.
-- Recuperación: revertir aplicación conservando las aulas y su procedencia.
begin;

create table if not exists public.live_session_repetitions (
  session_id uuid primary key references public.live_sessions(id) on delete cascade,
  source_session_id uuid not null references public.live_sessions(id),
  organization_id uuid not null references public.organizations(id),
  actor_id uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  check (session_id <> source_session_id)
);
alter table public.live_session_repetitions enable row level security;
revoke all on public.live_session_repetitions from public, anon, authenticated;
grant select, insert on public.live_session_repetitions to service_role;

-- Usada solo por el servidor; bloquea también las filas de autorización para
-- que una revocación concurrente se ordene antes o después de la finalización.
create or replace function public.live_repeat_source(p_org uuid, p_actor uuid, p_source uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare s public.live_sessions; c public.courses; st public.live_studio_state;
  member_role text;
begin
  perform 1 from public.organizations where id=p_org and is_active for share;
  if not found then raise exception 'LIVE_REPEAT_FORBIDDEN'; end if;
  perform 1 from public.users where id=p_actor and is_banned is not true for share;
  if not found then raise exception 'LIVE_REPEAT_FORBIDDEN'; end if;
  select role into member_role from public.organization_users
    where organization_id=p_org and user_id=p_actor and status='active' for share;
  if not found then raise exception 'LIVE_REPEAT_FORBIDDEN'; end if;
  if member_role not in ('owner','admin') then
    perform 1 from public.organization_instructors
      where organization_id=p_org and user_id=p_actor for share;
    if not found then raise exception 'LIVE_REPEAT_FORBIDDEN'; end if;
  end if;
  select * into s from public.live_sessions where id=p_source and organization_id=p_org for update;
  if not found or (s.instructor_id<>p_actor and member_role not in ('owner','admin')) then
    raise exception 'LIVE_REPEAT_FORBIDDEN';
  end if;
  select * into c from public.courses where id=s.course_id for share;
  if not found or c.instructor_id is distinct from p_actor or c.is_active is not true
    or (c.hybrid_organization_id is not null and (c.hybrid_organization_id<>p_org or c.hybrid_activated_at is null)) then
    raise exception 'LIVE_REPEAT_FORBIDDEN';
  end if;
  if s.status<>'ended' then raise exception 'LIVE_REPEAT_NOT_ENDED'; end if;
  select * into st from public.live_studio_state where session_id=p_source for update;
  return jsonb_build_object('session',to_jsonb(s),'revision',coalesce(st.revision,0),'state',st.state);
end $$;

-- Calcula el contenido en la transacción a partir de la fuente autorizada. No
-- acepta del cliente un estado de aula ni propaga respuestas o datos personales.
create or replace function public.live_finalize_repeat_video_session(
  p_request uuid, p_session jsonb, p_remote text, p_password text, p_account text,
  p_source uuid, p_expected bigint, p_assets text[]
) returns public.live_sessions language plpgsql security invoker set search_path = '' as $$
declare snapshot jsonb; original jsonb; content jsonb; item jsonb; field text;
  old_path text; new_path text; paths text[] := array[]::text[];
  org uuid := (p_session->>'organization_id')::uuid;
  actor uuid := (p_session->>'instructor_id')::uuid;
  s public.live_sessions; result public.live_sessions; attached integer;
begin
  snapshot := public.live_repeat_source(org,actor,p_source);
  s := jsonb_populate_record(null::public.live_sessions,snapshot->'session');
  if (snapshot->>'revision')::bigint is distinct from p_expected then
    raise exception 'LIVE_REPEAT_CHANGED';
  end if;
  if (p_session->>'course_id')::uuid is distinct from s.course_id
    or p_session->>'title' is distinct from s.title
    or coalesce(p_session->>'description','') is distinct from coalesce(s.description,'')
    or (p_session->>'duration_minutes')::integer is distinct from s.duration_minutes
    or p_session->>'session_type' is distinct from s.session_type
    or p_request=p_source or (p_session->>'starts_at') is null
    or not isfinite((p_session->>'starts_at')::timestamptz)
    or (p_session->>'starts_at')::timestamptz<=clock_timestamp() then
    raise exception 'LIVE_REPEAT_INVALID';
  end if;
  original := coalesce(snapshot->'state','null'::jsonb);
  content := jsonb_build_object('version',1,'revision',1,
    'engine_revision',original->'engine_revision',
    'moderation',jsonb_build_object('locked',false,'reactions',true,'message_interval_seconds',0,'restrictions','{}'::jsonb),
    'reaction_events','[]'::jsonb,'participation','{}'::jsonb,'messages','[]'::jsonb,
    'members','[]'::jsonb,'rooms','[]'::jsonb,'scenes','[]'::jsonb,'active_scene_id',null,
    'materials','[]'::jsonb,'quizzes',coalesce(original->'quizzes','[]'::jsonb),
    'active_quiz_id',null,'answers','[]'::jsonb,'practices',coalesce(original->'practices','[]'::jsonb),
    'submissions','[]'::jsonb,'clock',null);
  if original ? 'engine_preparation' then
    content := content || jsonb_build_object('engine_preparation',original->'engine_preparation');
  end if;
  foreach field in array array['scenes','materials'] loop
    for item in select value from jsonb_array_elements(coalesce(original->field,'[]'::jsonb)) loop
      old_path := item->>'asset_path';
      if old_path is not null then
        if split_part(old_path,'/',1)<>org::text or split_part(old_path,'/',2)<>p_source::text
          or array_length(string_to_array(old_path,'/'),1)<>3
          or split_part(old_path,'/',3) !~ '^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)*$'
          or not exists(select 1 from public.live_studio_assets where path=old_path
            and session_id=p_source and status='attached') then
          raise exception 'LIVE_REPEAT_ASSET_INVALID';
        end if;
        new_path := org::text||'/'||p_request::text||'/'||split_part(old_path,'/',3);
        if not new_path=any(paths) then paths := array_append(paths,new_path); end if;
        item := jsonb_set(item,'{asset_path}',to_jsonb(new_path));
      end if;
      content := jsonb_set(content,array[field],(content->field)||jsonb_build_array(item));
    end loop;
  end loop;
  if p_assets is null or cardinality(paths)<>cardinality(p_assets)
    or not (paths @> p_assets and paths <@ p_assets) then raise exception 'LIVE_REPEAT_ASSET_INVALID'; end if;
  result := public.live_finalize_video_session(p_request,p_session,p_remote,p_password,p_account);
  update public.live_studio_assets set session_id=result.id,status='attached'
    where path=any(paths) and session_id is null and status='staged';
  get diagnostics attached = row_count;
  if attached<>cardinality(paths) then raise exception 'LIVE_REPEAT_ASSET_INVALID'; end if;
  insert into public.live_studio_state(session_id,revision,state) values(result.id,1,content);
  insert into public.live_studio_revisions(session_id,revision) values(result.id,1);
  insert into public.live_session_repetitions(session_id,source_session_id,organization_id,actor_id)
    values(result.id,p_source,org,actor);
  -- La audiencia personalizada no debe convertirse en acceso para todo el curso.
  -- live_save_session_audience toma el mismo lock de live_sessions que la fuente.
  insert into public.live_session_audiences(session_id,mode,user_ids,team_ids,revision,updated_by)
    select result.id,mode,user_ids,team_ids,1,actor
    from public.live_session_audiences where session_id=p_source;
  insert into public.hybrid_publication_live_sessions
    (source_organization_id,artifact_id,template_id,publication_id,session_id,prepared_at,source_revision,preparation_revision)
    select source_organization_id,artifact_id,template_id,publication_id,result.id,now(),source_revision,preparation_revision
    from public.hybrid_publication_live_sessions where session_id=p_source;
  return result;
end $$;

revoke all on function public.live_repeat_source(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.live_repeat_source(uuid,uuid,uuid) to service_role;
revoke all on function public.live_finalize_repeat_video_session(uuid,jsonb,text,text,text,uuid,bigint,text[]) from public,anon,authenticated;
grant execute on function public.live_finalize_repeat_video_session(uuid,jsonb,text,text,text,uuid,bigint,text[]) to service_role;
commit;
