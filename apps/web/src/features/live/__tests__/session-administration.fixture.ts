import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import type { LiveContext } from '../server';
import { createWorkspaceDatabase } from './workspace-database.fixture';
import { emptyStudioState } from '../live-studio-domain';

export const qaId = (value: number) => `51000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
export const qa = { org: qaId(1), otherOrg: qaId(2), admin: qaId(3), teacher: qaId(4), next: qaId(5), learner: qaId(6), outsider: qaId(7), course: qaId(8), session: qaId(9), template: qaId(10) };
export const future = '2099-12-10T14:43:00.000Z';
export const preparation = { minutes: 90, blocks: [{ id: 'actividad', purpose: 'Diseñar', minutes: 90, explanation: 'Preparación reservada', activity: 'Caso sintético', criteria: ['Justificar'], practice_ids: [] }], speaker_notes: [] };
export async function administrationDatabase() {
  const db = await createWorkspaceDatabase(true);
  await db.exec(`alter table users add column platform_role text, add column username text, add column email text, add column email_verified boolean, add column last_name text;
    create table organization_nodes(id uuid primary key,organization_id uuid references organizations(id),name text,type text);
    create table organization_node_users(node_id uuid references organization_nodes(id),user_id uuid references users(id));
    create unique index qa_membership_identity on organization_users(organization_id,user_id);
    alter table organizations add column slug text;
    alter table courses add column hybrid_organization_id uuid,
      add column is_active boolean default true, add column hybrid_activated_at timestamptz default now();
    create table live_studio_state(session_id uuid primary key references live_sessions(id),state jsonb,revision integer default 0,updated_at timestamptz default now());
    create table live_recording_runs(id uuid primary key default gen_random_uuid(),session_id uuid references live_sessions(id));
    create table instructor_calendar_events(session_id uuid primary key references live_sessions(id),provider text,remote_id text);
    create table hybrid_publication_live_sessions(session_id uuid unique references live_sessions(id),template_id uuid,publication_id uuid);
  `);
  for (const file of ['20261019120000_live_video_sdk.sql','20261210120000_live_session_administration.sql','20261210120100_live_catalog_assignment_names.sql','20261210120000_live_session_administration.sql','20261210120100_live_catalog_assignment_names.sql','20261212183649_live_session_audience.sql','20261212183649_live_session_audience.sql','20261212210000_live_session_audience_admin.sql','20261212210000_live_session_audience_admin.sql','20261213120000_live_session_reruns.sql','20261213120000_live_session_reruns.sql'])
    await db.exec(readFileSync(resolve(process.cwd(),'../../supabase/migrations',file),'utf8'));
  await db.exec('grant select,insert,update,delete on all tables in schema public to service_role; revoke update,delete on live_session_admin_audit from service_role');
  return db;
}
export async function seedAdministration(db: PGlite) {
  await db.exec('reset role; truncate organization_users,organization_course_assignments,users,organizations,courses,live_sessions,live_session_admin_audit cascade');
  await db.query(`insert into organizations(id,slug) values ($1,'qa-escuela'),($2,'otra-empresa')`, [qa.org,qa.otherOrg]);
  for (const [key,name] of [['admin','Admin QA'],['teacher','Anterior QA'],['next','Alex sintético'],['learner','Alumno QA'],['outsider','Otra empresa']] as const)
    await db.query('insert into users(id,display_name) values($1,$2)',[qa[key],name]);
  await db.query(`insert into organization_users values($1,$2,'admin','active'),($1,$3,'member','active'),($1,$4,'member','active'),($1,$5,'member','active'),($6,$7,'admin','active')`,[qa.org,qa.admin,qa.teacher,qa.next,qa.learner,qa.otherOrg,qa.outsider]);
  await db.query('insert into organization_instructors(organization_id,user_id) values($1,$2),($1,$3)',[qa.org,qa.teacher,qa.next]);
  await db.query('insert into courses(id,instructor_id,title,hybrid_organization_id) values($1,$2,$3,$4)',[qa.course,qa.next,'IA en educación · sintético',qa.org]);
  await db.query(`insert into live_sessions(id,organization_id,course_id,instructor_id,title,starts_at,duration_minutes,video_provider) values($1,$2,$3,$4,'Actividad de aula sintética',now()-interval '2 days',90,'zoom-video')`,[qa.session,qa.org,qa.course,qa.teacher]);
  await db.query('insert into live_video_credentials values($1,$2,$3,$4,$5)',[qa.session,'qa_aula','recurso_sintetico','qa123','cuenta_sintetica']);
  await db.query('insert into hybrid_publication_live_sessions values($1,$2,$3)',[qa.session,qa.template,qaId(11)]);
  await db.query('insert into live_studio_state(session_id,state) values($1,$2)',[qa.session,{...emptyStudioState(),engine_preparation:preparation}]);
  await db.exec('set role service_role');
}

/** Adaptador exclusivamente de pruebas: ejecuta SELECT/RPC reales contra PostgreSQL local. */
export function administrationClient(db: PGlite) {
  const identifier = (value: string) => { if (!/^[a-z_]+$/.test(value)) throw new Error('Identificador inválido de prueba'); return value; };
  return {
    from(table: string) {
      const params: unknown[] = []; const predicates: string[] = [];
      let columns='*', count: number | undefined, remove=false;
      const run = async (single=false) => {
        try { const {rows} = await db.query(`${remove ? 'delete' : 'select '+columns} from public.${identifier(table)}${predicates.length ? ' where '+predicates.join(' and ') : ''}${count !== undefined ? ' limit '+count : ''}`,params); return { data: single ? rows[0] ?? null : rows,error:null }; }
        catch(error) { return { data:null,error:{message:String(error)} }; }
      };
      const query = {
        delete() { remove=true;return query; },
        select(value: string) { columns=value.split(',').map(identifier).join(','); return query; },
        eq(key: string,value: unknown) { params.push(value); predicates.push(`${identifier(key)}=$${params.length}`); return query; },
        in(key: string,values: unknown[]) { const slots=values.map(value=>{params.push(value);return '$'+params.length;}); predicates.push(`${identifier(key)} in (${slots.join(',')})`); return query; },
        or(value: string) { if(value!=='status.is.null,status.neq.cancelled')throw new Error('Filtro inesperado');predicates.push("(status is null or status<>'cancelled')");return query; },
        limit(value: number) { count=value;return query; },
        single:()=>run(true),maybeSingle:()=>run(true),then:(resolve: (value: unknown)=>unknown)=>run().then(resolve),
      }; return query;
    },
    async rpc(name: string,args: Record<string,unknown>) {
      try { const slots=Object.keys(args).map((key,index)=>`${identifier(key)} => $${index+1}`).join(',');
        const {rows}=await db.query<{result:unknown}>(`select to_jsonb(public.${identifier(name)}(${slots})) as result`,Object.values(args)); return {data:rows[0].result,error:null};
      } catch(error) { return {data:null,error:{message:error instanceof Error ? error.message : String(error)}}; }
    },
  };
}
export function administrationContext(db: PGlite, actor=qa.admin, org=qa.org): LiveContext {
  return { db:administrationClient(db),userId:actor,orgId:org,isAdmin:actor===qa.admin || actor===qa.outsider,canTeach:actor!==qa.learner,instructor:null } as unknown as LiveContext;
}
