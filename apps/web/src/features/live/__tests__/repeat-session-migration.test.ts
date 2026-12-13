// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { administrationDatabase, seedAdministration, qa, qaId, future } from './session-administration.fixture';
import { emptyStudioState } from '../live-studio-domain';
import { repeatSessionContent } from '../repeat-session-content';

let db: Awaited<ReturnType<typeof administrationDatabase>>;
const target = qaId(90);
const material = qaId(91);
const path = `${qa.org}/${qa.session}/${material}`;
const destination = `${qa.org}/${target}/${material}`;
const sourceState = { ...emptyStudioState(), revision: 5,
  materials: [{ id: material, name: 'Guía', kind: 'file' as const, asset_path: path, mime: 'application/pdf', bytes: 8 }],
  quizzes: [{ id: qaId(92), question: 'Pregunta', options: ['Sí','No'], correct: 0 }],
  messages: [{ id: qaId(93), user_id: qa.learner, author: 'Alumno privado', instructor: false, content: 'Mensaje privado', question: false, room_id: null, created_at: '2026-12-12T00:00:00.000Z' }],
  answers: [{ quiz_id: qaId(92), user_id: qa.learner, answer: 1 }],
  published_document_ids: ['documento-anterior'],
};
const sql = readFileSync(resolve(process.cwd(),'../../supabase/migrations/20261213020000_repeat_live_session.sql'),'utf8');
beforeAll(async () => {
  db = await administrationDatabase();
  await db.exec(`alter table hybrid_publication_live_sessions add column source_organization_id uuid, add column artifact_id uuid,
      add column prepared_at timestamptz, add column source_revision bigint, add column preparation_revision bigint;
    create table live_studio_assets(path text primary key,session_id uuid references live_sessions(id),status text);
    create table live_studio_revisions(session_id uuid primary key references live_sessions(id),revision bigint);
    grant select,insert,update,delete on all tables in schema public to service_role;`);
  await db.exec(sql); await db.exec(sql);
});
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await seedAdministration(db); await db.exec('reset role');
  await db.query(`update live_sessions set status='ended',instructor_id=$1 where id=$2`,[qa.next,qa.session]);
  await db.query(`update live_studio_state set state=$1,revision=5 where session_id=$2`,[sourceState,qa.session]);
  await db.query(`insert into live_studio_assets values($1,$2,'attached'),($3,null,'staged')`,[path,qa.session,destination]);
  await db.query(`insert into live_scheduling_requests(id,organization_id,user_id,payload_hash,state) values($1,$2,$3,$4,'pending')`,[target,qa.org,qa.next,'a'.repeat(64)]);
  await db.exec('set role service_role');
});
async function finalize(actor=qa.next, org=qa.org, expected=5, assets=[destination]) {
  const session = { organization_id:org,instructor_id:actor,course_id:qa.course,title:'Actividad de aula sintética',description:'',starts_at:future,duration_minutes:90,session_type:'meeting' };
  return db.query<{result:{id:string}}>('select to_jsonb(public.live_finalize_repeat_video_session($1,$2,$3,$4,$5,$6,$7,$8)) result',
    [target,session,'nuevo_recurso_sintetico','qa123','cuenta_sintetica',qa.session,expected,assets]);
}
it('crea otra aula con contenido independiente, sin actividad y conserva el origen',async()=>{
  const before = await db.query('select * from live_sessions where id=$1',[qa.session]);
  await finalize();
  const { rows } = await db.query<{state:unknown}>('select state from live_studio_state where session_id=$1',[target]);
  expect(rows[0].state).toEqual(repeatSessionContent(sourceState,qa.org,qa.session,target));
  expect(await db.query('select * from live_sessions where id=$1',[qa.session])).toEqual(before);
  const original = await db.query<{state:unknown}>('select state from live_studio_state where session_id=$1',[qa.session]);
  expect(original.rows[0].state).toEqual(sourceState);
  const asset = await db.query<{session_id:string}>('select session_id from live_studio_assets where path=$1',[destination]);
  expect(asset.rows[0].session_id).toBe(target);
  const links = await db.query('select source_session_id from live_session_repetitions where session_id=$1',[target]);
  expect(links.rows).toEqual([{source_session_id:qa.session}]);
  const responses = await db.query('select * from live_attendance where session_id=$1',[target]);
  expect(responses.rows).toEqual([]);
});
it.each([['alumno',qa.learner,qa.org],['otro tenant',qa.outsider,qa.otherOrg],['otro instructor',qa.teacher,qa.org],['admin sin autoría',qa.admin,qa.org]])('rechaza %s sin crear aula',async(_name,actor,org)=>{
  await expect(finalize(actor,org)).rejects.toThrow('LIVE_REPEAT_FORBIDDEN');
  expect((await db.query('select id from live_sessions where id=$1',[target])).rows).toEqual([]);
});
it.each(['scheduled','live','cancelled'])('rechaza estado %s',async(status)=>{
  await db.exec('reset role'); await db.query('update live_sessions set status=$1 where id=$2',[status,qa.session]); await db.exec('set role service_role');
  await expect(finalize()).rejects.toThrow('LIVE_REPEAT_NOT_ENDED');
});
it.each(["update organization_users set status='inactive' where user_id='"+qa.next+"'",
  "update users set is_banned=true where id='"+qa.next+"'",
  "update courses set is_active=false",
  "update courses set instructor_id='"+qa.teacher+"'",
  "delete from organization_instructors where user_id='"+qa.next+"'"])( 'revalida cambios de autorización: %s',async(change)=>{
  await db.exec('reset role'); await db.exec(change); await db.exec('set role service_role');
  await expect(finalize()).rejects.toThrow('LIVE_REPEAT_FORBIDDEN');
});
it('rechaza revisión cambiada y archivos ajenos sin completar la solicitud',async()=>{
  await expect(finalize(qa.next,qa.org,4)).rejects.toThrow('LIVE_REPEAT_CHANGED');
  await expect(finalize(qa.next,qa.org,5,[`${qa.otherOrg}/${target}/${material}`])).rejects.toThrow('LIVE_REPEAT_ASSET_INVALID');
  expect((await db.query<{state:string}>('select state from live_scheduling_requests where id=$1',[target])).rows[0].state).toBe('pending');
});
it('revierte sesión, credenciales y solicitud si el archivo no puede adjuntarse',async()=>{
  await db.query("update live_studio_assets set status='purging' where path=$1",[destination]);
  await expect(finalize()).rejects.toThrow('LIVE_REPEAT_ASSET_INVALID');
  expect((await db.query('select id from live_sessions where id=$1',[target])).rows).toEqual([]);
  expect((await db.query('select * from live_video_credentials where session_id=$1',[target])).rows).toEqual([]);
});
it('no concede lectura, escritura ni ejecución a authenticated',async()=>{
  await db.exec('reset role; set role authenticated');
  await expect(db.query('select * from live_session_repetitions')).rejects.toThrow('permission denied');
  await expect(db.query('select public.live_repeat_source($1,$2,$3)',[qa.org,qa.next,qa.session])).rejects.toThrow('permission denied');
  await expect(finalize()).rejects.toThrow('permission denied');
});
it('conserva acceso seleccionado sin ampliarlo a todos los alumnos del curso',async()=>{
  await db.exec('reset role');
  await db.query("insert into live_session_audiences(session_id,mode,user_ids,revision) values($1,'selected',$2,1)",[qa.session,[qa.learner]]);
  await db.query('insert into organization_course_assignments(organization_id,course_id,user_id) values($1,$2,$3)',[qa.org,qa.course,qa.teacher]);
  await db.exec('set role service_role');
  await finalize();
  const audience=await db.query('select mode,user_ids,team_ids from live_session_audiences where session_id=$1',[target]);
  expect(audience.rows).toEqual([{mode:'selected',user_ids:[qa.learner],team_ids:[]}]);
  const canAccess=async(user:string)=>(await db.query<{allowed:boolean}>('select public.live_participant_allowed($1,$2,$3) allowed',[qa.org,target,user])).rows[0].allowed;
  expect(await canAccess(qa.learner)).toBe(true);
  expect(await canAccess(qa.teacher)).toBe(false);
});
it('mantiene el modo de acceso de organización sin arrastrar actividad',async()=>{
  await db.query("insert into live_session_audiences(session_id,mode,revision) values($1,'organization',2)",[qa.session]);
  await finalize();
  expect((await db.query('select mode,revision,updated_by from live_session_audiences where session_id=$1',[target])).rows)
    .toEqual([{mode:'organization',revision:1,updated_by:qa.next}]);
});
