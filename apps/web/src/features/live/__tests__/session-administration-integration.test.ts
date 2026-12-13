// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { administrationClient, administrationDatabase, future, preparation, qa, seedAdministration } from './session-administration.fixture';
import { editSessionAdministration } from '../services/session-administration.service';
import { administrationContext } from './session-administration.fixture';
import { POST as delivery } from '@/app/api/[orgSlug]/instructor/sessions/[sessionId]/delivery/route';
import { POST as hubCatalog } from '@/app/api/auth/live/catalog/route';
import { POST as hubStudio } from '@/app/api/auth/live/studio/route';
import { GET as academyDetail } from '@/app/api/[orgSlug]/live/[sessionId]/route';
import { GET as assignmentRead } from '@/app/api/[orgSlug]/live/[sessionId]/assignment/route';
import { GET as adminRead, PATCH as adminEdit } from '@/app/api/[orgSlug]/live/[sessionId]/administration/route';
import { GET as audienceRead, PUT as audienceSave } from '@/app/api/[orgSlug]/live/[sessionId]/audience/route';
import { GET as audienceMembers } from '@/app/api/[orgSlug]/live/[sessionId]/audience/members/route';
import { liveActorContext } from '../server';
import { SessionService } from '@/features/auth/services/session.service';

const mocked=vi.hoisted(()=>({client:undefined as unknown}));
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>mocked.client}));
vi.mock('@/features/auth/services/session.service',()=>({SessionService:{getCurrentUser:vi.fn()}}));
vi.mock('@/lib/rate-limit/advanced-rate-limit',()=>({rateLimitMiddleware:()=>null,RateLimitTier:{API_READ:'read',API_MUTATION:'write'}}));
vi.mock('@/features/instructor/calendar-auth.server',async()=>({
  ...await vi.importActual('@/features/instructor/calendar-auth.server'),
  calendarAccessToken:vi.fn(async()=>'token_sintetico'),
}));
let db: PGlite;
beforeAll(async()=>{db=await administrationDatabase();},60000);
beforeEach(async()=>{
  await seedAdministration(db);
  mocked.client={...administrationClient(db),auth:{getUser:async(token:string)=>({data:{user:Object.values(qa).includes(token.split('.')[0])?{id:token.split('.')[0]}:null},error:null})}};
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.admin} as never);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
afterAll(async()=>db?.close());
const params={params:Promise.resolve({orgSlug:'qa-escuela',sessionId:qa.session})};
function request(path:string,user:string,body?:unknown,extra:Record<string,string>={}) {
  return new NextRequest('https://academy.test'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${user}.qa.signature`,'Content-Type':'application/json',...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
const catalogRequest=(user:string,slug='qa-escuela')=>hubCatalog(request('/api/auth/live/catalog',user,{organization_slug:slug,view:'instructor',period:'upcoming'},{'X-Soflia-Catalog-Capabilities':'1'}));
const studioRequest=(user:string,type='snapshot',slug='qa-escuela')=>hubStudio(request('/api/auth/live/studio',user,{organization_slug:slug,session_id:qa.session,operation:{type}}, {'X-Soflia-Studio-Preparation':'1','X-Soflia-Studio-Recording-Notice':'1'}));

it('resuelve el QA desde API administrativa y conserva el horario exacto Academy/Hub y la preparación',async()=>{
  expect((await studioRequest(qa.next)).status).toBe(403);
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.next} as never);
  const diagnostic=await assignmentRead(request('/api/qa-escuela/live/'+qa.session+'/assignment',qa.next),params);
  expect(diagnostic.status).toBe(200);
  expect(await diagnostic.json()).toEqual({course_instructor_name:'Alex sintético',session_instructor_name:'Anterior QA'});
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.learner} as never);
  expect((await assignmentRead(request('/api/qa-escuela/live/'+qa.session+'/assignment',qa.learner),params)).status).toBe(403);
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.admin} as never);
  const info=await adminRead(request('/api/qa-escuela/live/'+qa.session+'/administration',qa.admin),params);
  expect(info.status).toBe(200);expect((await info.json()).revision).toBe(0);
  const write=(body:unknown)=>adminEdit(new NextRequest('https://academy.test/api/qa-escuela/live/'+qa.session+'/administration',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),params);
  expect((await write({action:'reassign',expected_revision:0,instructor_id:qa.next})).status).toBe(200);
  expect((await write({action:'reschedule',expected_revision:1,starts_at:future,time_zone:'America/Mexico_City'})).status).toBe(200);
  const detail=await academyDetail(request('/api/qa-escuela/live/'+qa.session+'?scope=mine',qa.admin),params);
  const academy=await detail.json();expect(detail.status).toBe(200);
  const response=await catalogRequest(qa.next);const agenda=await response.json();expect(response.status).toBe(200);
  expect(agenda.sessions).toHaveLength(1);
  expect(agenda.sessions[0]).toMatchObject({id:qa.session,instructor_name:'Alex sintético',duration_minutes:90});
  expect(Date.parse(agenda.sessions[0].starts_at)).toBe(Date.parse(academy.session.starts_at));
  expect(new Date(agenda.sessions[0].starts_at).toISOString()).toBe(future);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  const studio=await studioRequest(qa.next);expect(studio.status).toBe(200);
  expect(await studio.json()).toMatchObject({snapshot:{session_id:qa.session,user_id:qa.next,can_manage:true,state:{engine_preparation:preparation}}});
  expect((await studioRequest(qa.teacher)).status).toBe(403);
  expect((await catalogRequest(qa.teacher)).status).toBe(200);
  expect((await (await catalogRequest(qa.teacher)).json()).sessions).toEqual([]);
  expect((await studioRequest(qa.outsider,'snapshot','otra-empresa')).status).toBe(404);
  expect((await studioRequest(qa.next,'snapshot','otra-empresa')).status).toBe(403);
  expect((await (await catalogRequest(qa.outsider,'otra-empresa')).json()).sessions).toEqual([]);
});
it('emite acceso Video SDK al nuevo instructor con el aula y rol conservados sin llamadas remotas',async()=>{
  await editSessionAdministration(administrationContext(db),qa.session,{action:'reassign',expected_revision:0,instructor_id:qa.next});
  for(const [key,value] of Object.entries({ZOOM_VIDEO_SDK_KEY:'sdk_sintetica',ZOOM_VIDEO_SDK_SECRET:'secreto_sintetico',ZOOM_VIDEO_ACCOUNT_ID:'cuenta_sintetica',ZOOM_VIDEO_API_KEY:'api_sintetica',ZOOM_VIDEO_RECORDING_PRIVACY_APPROVED:'true'}))vi.stubEnv(key,value);
  const response=await studioRequest(qa.next,'zoom');const body=await response.json();expect(response.status).toBe(200);
  expect(body.zoom).toMatchObject({provider:'zoom-video',sessionName:'qa_aula',recording_required:true});
  const claims=JSON.parse(Buffer.from(body.zoom.token.split('.')[1],'base64url').toString());
  expect(claims).toMatchObject({session_key:qa.session,user_key:qa.next,role_type:1,tpc:'qa_aula'});
  expect((await studioRequest(qa.teacher,'zoom')).status).toBe(403);
});
it('concede ingreso audiovisual de participante a un administrador admitido por el instructor', async () => {
  for (const [key, value] of Object.entries({
    ZOOM_VIDEO_SDK_KEY: 'sdk_sintetica',
    ZOOM_VIDEO_SDK_SECRET: 'secreto_sintetico',
    ZOOM_VIDEO_ACCOUNT_ID: 'cuenta_sintetica',
    ZOOM_VIDEO_API_KEY: 'api_sintetica',
    ZOOM_VIDEO_RECORDING_PRIVACY_APPROVED: 'true',
  })) vi.stubEnv(key, value);

  expect((await studioRequest(qa.admin, 'zoom')).status).toBe(403);
  await db.query(
    "select public.live_save_session_audience($1,$2,$3,0,'organization','{}','{}')",
    [qa.org, qa.teacher, qa.session],
  );
  const response = await studioRequest(qa.admin, 'zoom');
  expect(response.status).toBe(200);
  const { zoom } = await response.json();
  expect(zoom).toMatchObject({ provider: 'zoom-video', sessionName: 'qa_aula' });
  const claims = JSON.parse(Buffer.from(zoom.token.split('.')[1], 'base64url').toString());
  expect(claims).toMatchObject({ session_key: qa.session, user_key: qa.admin, role_type: 0 });
  expect((await studioRequest(qa.outsider, 'zoom')).status).toBe(403);
});

it('aplica denegación HTTP, validación estricta y 409 de versión sin publicar datos de auditoría',async()=>{
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.teacher} as never);
  expect((await adminRead(request('/api/qa-escuela/live/'+qa.session+'/administration',qa.teacher),params)).status).toBe(403);
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.admin} as never);
  const write=(body:unknown)=>adminEdit(new NextRequest('https://academy.test/api/admin',{method:'PATCH',body:JSON.stringify(body)}),params);
  expect((await write({action:'reassign',expected_revision:0,instructor_id:qa.next,user_id:qa.admin})).status).toBe(400);
  expect((await write({action:'reassign',expected_revision:0,instructor_id:qa.next})).status).toBe(200);
  const stale=await write({action:'reschedule',expected_revision:0,starts_at:future,time_zone:'UTC'});
  expect(stale.status).toBe(409);expect(await stale.json()).toEqual({error:expect.stringContaining('Recarga')});
  expect((await liveActorContext(qa.next,qa.org)).isAdmin).toBe(false);
});

it('el instructor cancela la invitación desde producto sin cancelar la sesión y la habilita para reprogramar',async()=>{
  await db.query("insert into instructor_calendar_events values($1,'google','evento_sintetico')",[qa.session]);
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.teacher} as never);
  const outbound=vi.fn(async()=>new Response(null,{status:204}));vi.stubGlobal('fetch',outbound);
  const response=await delivery(request('/api/qa-escuela/instructor/sessions/'+qa.session+'/delivery',qa.teacher,{type:'cancel-invitation'}),params);
  expect(response.status).toBe(200);
  expect(outbound).toHaveBeenCalledWith('https://www.googleapis.com/calendar/v3/calendars/primary/events/evento_sintetico?sendUpdates=all',expect.objectContaining({method:'DELETE'}));
  const result=await editSessionAdministration(administrationContext(db),qa.session,{action:'reschedule',expected_revision:0,starts_at:future,time_zone:'America/Mexico_City'});
  expect(result.session).toMatchObject({id:qa.session,status:'scheduled'});
});

describe('acceso de participantes gestionado por un administrador', () => {
  const audiencePath='/api/qa-escuela/live/'+qa.session+'/audience';
  const as=(user:string)=>vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:user} as never);
  const read=async(user:string,path=audiencePath)=>{as(user);return audienceRead(request(path,user),params);};
  const members=async(user:string,query='')=>{as(user);return audienceMembers(request(audiencePath+'/members'+query,user),params);};
  const save=async(user:string,body:unknown)=>{as(user);return audienceSave(new NextRequest('https://academy.test'+audiencePath,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),params);};

  it('un administrador que no es el instructor consulta, guarda y ve el acceso efectivo', async () => {
    const directory=await read(qa.admin);
    expect(directory.status).toBe(200);
    expect(await directory.json()).toMatchObject({mode:'course',revision:0,closed:false});

    // Sin asignaciones del curso (caso Architect) nadie entra; los totales lo hacen visible.
    const empty=await members(qa.admin);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({total:0,matching:0,members:[],has_more:false,course_total:0,organization_total:3});

    expect((await save(qa.admin,{mode:'selected',revision:0,user_ids:[qa.learner],team_ids:[]})).status).toBe(200);
    const selected=await (await members(qa.admin)).json();
    expect(selected).toMatchObject({total:1,members:[{id:qa.learner,name:'Alumno QA'}]});

    expect((await save(qa.admin,{mode:'organization',revision:1,user_ids:[],team_ids:[]})).status).toBe(200);
    const everyone=await (await members(qa.admin)).json();
    // El instructor de la sesión entra como anfitrión y no se lista.
    expect(everyone.total).toBe(3);
    expect(everyone.members.map((member:{id:string})=>member.id)).not.toContain(qa.teacher);
    expect(await (await members(qa.admin,'?q=alumno')).json()).toMatchObject({total:3,matching:1,members:[{id:qa.learner}]});
  });

  it('el instructor asignado conserva la gestión y los demás miembros no pueden consultarla', async () => {
    expect((await read(qa.teacher)).status).toBe(200);
    expect((await members(qa.teacher)).status).toBe(200);
    for (const user of [qa.learner,qa.next]) {
      expect((await read(user)).status).toBe(403);
      expect((await members(user)).status).toBe(403);
      expect((await save(user,{mode:'organization',revision:0,user_ids:[],team_ids:[]})).status).toBe(403);
    }
  });

  it('rechaza versiones obsoletas y usuarios de otra organización', async () => {
    expect((await save(qa.admin,{mode:'organization',revision:0,user_ids:[],team_ids:[]})).status).toBe(200);
    const stale=await save(qa.admin,{mode:'course',revision:0,user_ids:[],team_ids:[]});
    expect(stale.status).toBe(409);
    const foreign=await save(qa.admin,{mode:'selected',revision:1,user_ids:[qa.outsider],team_ids:[]});
    expect(foreign.status).toBe(400);
  });
});
