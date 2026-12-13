// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { administrationClient, administrationDatabase, qa, qaId, seedAdministration } from './session-administration.fixture';
import { POST as studio } from '@/app/api/auth/live/studio/route';
import { POST as catalog } from '@/app/api/auth/live/catalog/route';
import { GET as readAudience, PUT as saveAudience } from '@/app/api/[orgSlug]/live/[sessionId]/audience/route';
import { GET as detail } from '@/app/api/[orgSlug]/live/[sessionId]/route';
import { SessionService } from '@/features/auth/services/session.service';
import { applyStudioCommand, emptyStudioState } from '../live-studio-domain';
import { ENGINE_DOCUMENT_LABELS } from '../engine-session-documents.contract';
import type { StudioState } from '../live-studio.contract';

const mocks=vi.hoisted(()=>({client:undefined as unknown,sign:vi.fn(),receipt:vi.fn()}));
vi.mock('../preparation-delivery.server',()=>({readPreparationDelivery:mocks.receipt}));
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>mocks.client}));
vi.mock('@/features/auth/services/session.service',()=>({SessionService:{getCurrentUser:vi.fn()}}));
vi.mock('@/lib/rate-limit/advanced-rate-limit',()=>({rateLimitMiddleware:()=>null,RateLimitTier:{API_READ:'read',API_MUTATION:'write'}}));
let db:PGlite, state:StudioState;
const now='2026-12-11T20:00:00.000Z';
const actor={id:qa.teacher,name:'Docente sintético',canManage:true,courseId:qa.course,status:'scheduled'};
const path=qa.org+'/'+qa.session+'/'+qaId(40);
const save=()=>db.query('update live_studio_state set state=$1 where session_id=$2',[state,qa.session]);
function request(user=qa.learner,slug='qa-escuela',operation:unknown={type:'snapshot'},sessionId=qa.session) {
 return new NextRequest('https://academy.test/api/auth/live/studio',{method:'POST',headers:{Authorization:'Bearer '+user+'.qa.signature','Content-Type':'application/json',...Object.fromEntries(['Participation','Preparation','Preparation-Receipt','Documents','Rooms','Lifecycle'].map(key=>['X-Soflia-Studio-'+key,'1']))},body:JSON.stringify({organization_slug:slug,session_id:sessionId,operation})});
}
beforeAll(async()=>{db=await administrationDatabase();await db.exec('reset role; create table live_studio_commands(session_id uuid,user_id uuid,id uuid,payload_hash text); grant select on live_studio_commands to service_role; set role service_role');},60000);
afterAll(async()=>db?.close());
beforeEach(async()=>{
 vi.clearAllMocks();mocks.receipt.mockResolvedValue({status:'ready',prepared_at:now,source_revision:1,preparation_revision:1});await seedAdministration(db);
 await db.query('insert into organization_course_assignments(organization_id,course_id,user_id) values($1,$2,$3)',[qa.org,qa.course,qa.learner]);
 await db.query('update live_sessions set starts_at=$1 where id=$2',['2099-12-11T20:00:00Z',qa.session]);
 const client=administrationClient(db);
 mocks.client={...client,auth:{getUser:async(token:string)=>({data:{user:Object.values(qa).includes(token.split('.')[0])?{id:token.split('.')[0]}:null},error:null})},storage:{from:()=>({createSignedUrls:mocks.sign})}};
 mocks.sign.mockImplementation(async(paths:string[])=>({data:paths.map(path=>({path,signedUrl:'https://storage.example/signed/publico'})),error:null}));
 state={...emptyStudioState(),engine_revision:'revision-sintetica',engine_payload_hash:'a'.repeat(64),
  engine_preparation:{minutes:15,blocks:[{id:'bloque',purpose:'Objetivo',minutes:15,explanation:'EXPLICACION_RESERVADA',activity:'Actividad',criteria:['CRITERIO_RESERVADO'],practice_ids:[]}],speaker_notes:[{scene_id:qaId(41),content:'NOTA_RESERVADA'}],
   documents:Object.entries(ENGINE_DOCUMENT_LABELS).map(([kind,title])=>({id:kind,kind:kind as keyof typeof ENGINE_DOCUMENT_LABELS,title,applicable:true,reason:'',block_ids:['bloque'],source_refs:[],participant_sections:kind==='participant_material'||kind==='assessment'?[{heading:'Consigna',body:kind==='assessment'?'EVALUACION_NO_PUBLICADA':'MATERIAL_PUBLICADO'}]:[],facilitator_sections:[{heading:'Reservado',body:'GUIA_Y_SOLUCION_RESERVADA'}]}))},
  materials:[{id:qaId(40),name:'Archivo del grupo',kind:'reading',asset_path:path,mime:'text/plain',bytes:10}],
  quizzes:[{id:qaId(42),question:'QUIZ_NO_PUBLICADO',options:['A','B'],correct:1},{id:qaId(43),question:'QUIZ_ACTIVO',options:['A','B'],correct:0}],
  answers:[{quiz_id:qaId(43),user_id:qa.next,answer:0}],submissions:[{practice_id:qaId(44),user_id:qa.next,content:'ENTREGA_AJENA',created_at:now}]};
 await save();
 vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.learner} as never);
});
it('proyecta antes, después y al retirar un único documento y quiz sin filtrar notas, guía, respuestas ni acuse',async()=>{
 const before=await studio(request());expect(before.status).toBe(200);const initial=await before.json();
 expect(mocks.receipt).not.toHaveBeenCalled();expect(initial.snapshot.published_documents).toEqual([]);expect(initial.snapshot.state.quizzes).toEqual([]);
 state=applyStudioCommand(state,{type:'publish_document',document_id:'participant_material',published:true},actor,qaId(45),now,()=>qaId(46));
 state=applyStudioCommand(state,{type:'publish_quiz',quiz_id:qaId(43)},actor,qaId(47),now,()=>qaId(48));await save();
 const response=await studio(request());expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('no-store');
 const body=await response.json();expect(body.snapshot.published_documents).toEqual([{id:'participant_material',kind:'participant_material',title:ENGINE_DOCUMENT_LABELS.participant_material,sections:[{heading:'Consigna',body:'MATERIAL_PUBLICADO'}]}]);
 expect(body.snapshot.state.quizzes).toEqual([{id:qaId(43),question:'QUIZ_ACTIVO',options:['A','B']}]);
 expect(body.snapshot.state.answers).toEqual([]);expect(body.snapshot.state.submissions).toEqual([]);
 expect(JSON.stringify(body)).not.toMatch(/RESERVAD|NO_PUBLICAD|ENTREGA_AJENA|engine_preparation|engine_payload_hash|preparation_delivery|correct/);
 expect(mocks.sign).toHaveBeenLastCalledWith([path],900);
 const instructor=await studio(request(qa.teacher));expect(instructor.status).toBe(200);const privateBody=await instructor.json();
 expect(privateBody.snapshot.state.engine_preparation.speaker_notes[0].content).toBe('NOTA_RESERVADA');expect(privateBody.snapshot.state.quizzes).toHaveLength(2);
 state=applyStudioCommand(state,{type:'publish_document',document_id:'participant_material',published:false},actor,qaId(49),now,()=>qaId(50));
 state=applyStudioCommand(state,{type:'publish_quiz',quiz_id:null},actor,qaId(51),now,()=>qaId(52));await save();
 const withdrawn=await (await studio(request())).json();expect(withdrawn.snapshot.published_documents).toEqual([]);expect(withdrawn.snapshot.state.quizzes).toEqual([]);
});
it('un administrador invitado abre la sesión de otro instructor como participante', async () => {
  expect((await studio(request(qa.admin))).status).toBe(403);
  await db.query("select public.live_save_session_audience($1,$2,$3,0,'selected',$4,'{}')", [qa.org, qa.teacher, qa.session, [qa.admin]]);
  const response = await studio(request(qa.admin));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ snapshot: { user_id: qa.admin, can_manage: false } });
  expect((await studio(request(qa.admin, 'qa-escuela', { type: 'upload', name: 'Reserva', mime: 'text/plain', bytes: 10 }))).status).toBe(403);
});
it('configura la audiencia de esta sesión, valida equipos y respeta los cambios de membresía', async () => {
  const ownTeam = qaId(70), foreignTeam = qaId(71);
  await db.query("insert into organization_nodes values($1,$2,'Equipo local','team'),($3,$4,'Equipo ajeno','team')", [ownTeam, qa.org, foreignTeam, qa.otherOrg]);
  await db.query("insert into organization_node_users values($1,$2)", [ownTeam, qa.next]);
  const endpoint = 'https://academy.test/api/qa-escuela/live/' + qa.session + '/audience';
  const params = { params: Promise.resolve({ orgSlug: 'qa-escuela', sessionId: qa.session }) };
  const update = (user_ids: string[], team_ids: string[], revision = 0) => saveAudience(new NextRequest(endpoint, {
    method: 'PUT', body: JSON.stringify({ mode: 'selected', user_ids, team_ids, revision }),
  }), params);

  // Un miembro sin rol administrativo ni la sesión asignada no consulta ni cambia el acceso.
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({ id: qa.learner } as never);
  expect((await readAudience(new NextRequest(endpoint), params)).status).toBe(403);
  expect((await update([qa.learner], [ownTeam])).status).toBe(403);
  // El administrador de la organización sí gestiona el acceso de sesiones ajenas (p. ej. de Architect).
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({ id: qa.admin } as never);
  expect((await readAudience(new NextRequest(endpoint), params)).status).toBe(200);
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({ id: qa.teacher } as never);
  const directory = await readAudience(new NextRequest(endpoint + '?q=equipo'), params);
  expect(directory.status).toBe(200);
  expect(await directory.json()).toMatchObject({ teams: [{ id: ownTeam, name: 'Equipo local' }], mode: 'course' });
  expect((await update([qa.outsider], [])).status).toBe(400);
  expect((await update([], [foreignTeam])).status).toBe(400);
  expect((await update([qa.admin], [ownTeam])).status).toBe(200);
  expect((await update([], [], 0)).status).toBe(409);

  expect((await studio(request(qa.learner))).status).toBe(403);
  const invited = await studio(request(qa.next));
  expect(invited.status).toBe(200);
  expect(await invited.json()).toMatchObject({ snapshot: { can_manage: false, user_id: qa.next } });
  const agenda = await catalog(new NextRequest('https://academy.test/api/auth/live/catalog', {
    method: 'POST', headers: { Authorization: 'Bearer ' + qa.next + '.qa.signature', 'Content-Type': 'application/json' },
    body: JSON.stringify({ organization_slug: 'qa-escuela', view: 'student' }),
  }));
  expect(agenda.status).toBe(200);
  expect(await agenda.json()).toMatchObject({ sessions: [{ id: qa.session, course_title: 'IA en educación · sintético' }] });
  await db.query("delete from organization_node_users where node_id=$1", [ownTeam]);
  expect((await studio(request(qa.next))).status).toBe(403);
  expect((await studio(request(qa.admin))).status).toBe(200);
  await db.query("update live_sessions set status='ended' where id=$1", [qa.session]);
  expect((await update([], [], 1)).status).toBe(409);
});

it('mantiene la tabla y los RPC de audiencia fuera del alcance de clientes públicos', async () => {
  await db.exec('set role authenticated');
  try {
    await expect(db.query('select * from public.live_session_audiences')).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('select public.live_participant_allowed($1,$2,$3)',[qa.org,qa.session,qa.learner])).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('select public.live_read_session_audience($1,$2,$3)',[qa.org,qa.teacher,qa.session])).rejects.toMatchObject({ code: '42501' });
    await expect(db.query("select public.live_save_session_audience($1,$2,$3,0,'organization','{}','{}')",[qa.org,qa.teacher,qa.session])).rejects.toMatchObject({ code: '42501' });
  } finally {
    await db.exec('set role service_role');
  }
});
it('deniega publicación y subida al participante desde servidor',async()=>{
 for(const operation of [{type:'upload',name:'Reserva',mime:'text/plain',bytes:10},{type:'command',id:qaId(55),revision:0,command:{type:'publish_document',document_id:'assessment',published:true}}]) {
  const response=await studio(request(qa.learner,'qa-escuela',operation));expect(response.status).toBe(403);expect(await response.text()).not.toContain('RESERVADA');
 }
 expect(mocks.sign).not.toHaveBeenCalled();
});
it('agenda y enlaces directos respetan asignación y tenant en Academy y Hub',async()=>{
 await db.query('insert into courses(id,instructor_id,title,hybrid_organization_id) values($1,$2,$3,$4)',[qaId(60),qa.outsider,'Curso ajeno sintético',qa.otherOrg]);
 await db.query('insert into live_sessions(id,organization_id,course_id,instructor_id,title,starts_at,duration_minutes) values($1,$2,$3,$4,$5,$6,30)',[qaId(61),qa.otherOrg,qaId(60),qa.outsider,'AULA_AJENA','2099-12-11T20:00:00Z']);
 await db.query('insert into organization_course_assignments(organization_id,course_id,user_id) values($1,$2,$3)',[qa.otherOrg,qaId(60),qa.outsider]);
 const agenda=async(user:string,slug:string)=>catalog(new NextRequest('https://academy.test/api/auth/live/catalog',{method:'POST',headers:{Authorization:'Bearer '+user+'.qa.signature'},body:JSON.stringify({organization_slug:slug,view:'student'})}));
 expect((await (await agenda(qa.learner,'qa-escuela')).json()).sessions.map((s:{id:string})=>s.id)).toEqual([qa.session]);
 expect((await (await agenda(qa.outsider,'otra-empresa')).json()).sessions.map((s:{id:string})=>s.id)).toEqual([qaId(61)]);
 expect((await agenda(qa.outsider,'qa-escuela')).status).toBe(403);
 expect((await studio(request(qa.outsider,'otra-empresa'))).status).toBe(404);
 expect((await studio(request(qa.learner,'qa-escuela',{type:'snapshot'},qaId(61)))).status).toBe(404);
 expect((await studio(request(qa.outsider))).status).toBe(403);
 expect((await studio(request(qa.next))).status).toBe(403);
 const params={params:Promise.resolve({orgSlug:'otra-empresa',sessionId:qa.session})};
 vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.outsider} as never);
 expect((await detail(new NextRequest('https://academy.test/api/otra-empresa/live/'+qa.session),params)).status).toBe(404);
 vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.learner} as never);
 const response=await detail(new NextRequest('https://academy.test/api/qa-escuela/live/'+qa.session),{params:Promise.resolve({orgSlug:'qa-escuela',sessionId:qa.session})});
 expect(response.status).toBe(200);expect(await response.text()).not.toMatch(/preparation_delivery|RESERVADA|credentials/);
});
it.each(['membership','assignment','role','blocked','withdrawn'])('rechaza una lectura si cambia %s durante la firma de assets',async change=>{
 state.published_document_ids=['participant_material'];await save();
 mocks.sign.mockImplementationOnce(async()=>{
  if(change==='membership')await db.query("update organization_users set status='inactive' where user_id=$1",[qa.learner]);
  else if(change==='assignment')await db.query("update organization_course_assignments set status='cancelled' where user_id=$1",[qa.learner]);
  else if(change==='role')await db.query('delete from organization_instructors where user_id=$1',[qa.teacher]);
  else {state={...state,revision:state.revision+1,...(change==='blocked'?{moderation:{...state.moderation,restrictions:{[qa.learner]:'blocked' as const}}}:{published_document_ids:[]})};await save();}
  return {data:[{path,signedUrl:'https://storage.example/signed/publico'}],error:null};
 });
 if(change==='role')await db.query('insert into organization_course_assignments(organization_id,course_id,user_id) values($1,$2,$3)',[qa.org,qa.course,qa.teacher]);
 const response=await studio(request(change==='role'?qa.teacher:qa.learner));
 expect(response.status).toBe(change==='withdrawn'?409:403);expect(await response.text()).not.toMatch(/MATERIAL_PUBLICADO|NOTA_RESERVADA|signedUrl|snapshot/);
});

it('deniega un bloqueo ya vigente y no consulta ni firma contenidos privados',async()=>{
 state.moderation.restrictions[qa.learner]='blocked';await save();
 expect((await studio(request())).status).toBe(403);expect(mocks.sign).not.toHaveBeenCalled();
});

it('no entrega el acuse de Academy si pierde el rol durante su consulta',async()=>{
 vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.teacher} as never);
 await db.query('insert into organization_course_assignments(organization_id,course_id,user_id) values($1,$2,$3)',[qa.org,qa.course,qa.teacher]);
 mocks.receipt.mockImplementationOnce(async()=>{
  await db.query('delete from organization_instructors where user_id=$1',[qa.teacher]);
  return {status:'ready',prepared_at:now,source_revision:1,preparation_revision:1};
 });
 const response=await detail(new NextRequest('https://academy.test/api/qa-escuela/live/'+qa.session),{params:Promise.resolve({orgSlug:'qa-escuela',sessionId:qa.session})});
 expect(response.status).toBe(403);expect(await response.text()).not.toContain('preparation_delivery');
});

it.each(['banned','inactive'])('deniega cuenta u organización %s desde las rutas reales',async kind=>{
 if(kind==='banned')await db.query('update users set is_banned=true where id=$1',[qa.learner]);
 else await db.query('update organizations set is_active=false where id=$1',[qa.org]);
 expect((await studio(request())).status).toBe(403);expect(mocks.sign).not.toHaveBeenCalled();
});
