// @vitest-environment node
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { administrationDatabase, administrationClient, seedAdministration, qa, qaId } from './session-administration.fixture';
import { POST } from '@/app/api/internal/jobs/zoom-video/route';
import { POST as studio } from '@/app/api/auth/live/studio/route';
import { GET as detail } from '@/app/api/[orgSlug]/live/[sessionId]/route';
import { SessionService } from '@/features/auth/services/session.service';
import { sessionStatusLabel } from '../session-presentation';

const mocked=vi.hoisted(()=>({client:undefined as unknown}));
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>mocked.client}));
vi.mock('@/features/auth/services/session.service',()=>({SessionService:{getCurrentUser:vi.fn()}}));
vi.mock('@/lib/rate-limit/advanced-rate-limit',()=>({rateLimitMiddleware:()=>null,RateLimitTier:{API_READ:'read',API_MUTATION:'write'}}));
const secret='video_secreto_sintetico';
let db:PGlite;
let rpc:ReturnType<typeof vi.fn>;
const start=new Date(Date.now()-600000).toISOString();
const later=new Date(Date.now()-300000).toISOString();
const end=new Date(Date.now()-60000).toISOString();
const input=(event='session.started',instance='instancia_qa',started=start)=>({event,event_ts:Date.now(),payload:{account_id:'cuenta_sintetica',object:{id:instance,session_id:instance,session_name:'qa_aula',session_key:qa.session,start_time:started,...(event==='session.ended'?{end_time:end}:{})}}});
function deliveryWithoutSessionKey(event = 'session.started', legacyId = false) {
  const delivery = input(event);
  const { id, session_id, session_name, start_time, end_time } = delivery.payload.object;
  return {
    ...delivery,
    payload: {
      ...delivery.payload,
      object: { id, ...(!legacyId ? { session_id } : {}), session_name, start_time, end_time },
    },
  };
}
function signed(body:unknown,timestamp=String(Math.floor(Date.now()/1000)),key=secret) {
  const raw=JSON.stringify(body);
  const signature='v0='+createHmac('sha256',key).update(`v0:${timestamp}:${raw}`).digest('hex');
  return new NextRequest('https://academy.test/api/internal/jobs/zoom-video',{method:'POST',headers:{'x-zm-request-timestamp':timestamp,'x-zm-signature':signature},body:raw});
}
const state=async()=>(await db.query<{status:string;admin_revision:number}>('select status,admin_revision from live_sessions where id=$1',[qa.session])).rows[0];
const snapshot=(modern=true,operation={type:'snapshot'},user=qa.teacher)=>studio(new NextRequest('https://academy.test/api/auth/live/studio',{method:'POST',headers:{Authorization:`Bearer ${user}.qa.signature`,...(modern?{'X-Soflia-Studio-Lifecycle':'1'}:{})},body:JSON.stringify({organization_slug:'qa-escuela',session_id:qa.session,operation})}));
beforeAll(async()=>{
  db=await administrationDatabase();
  const sql=readFileSync(resolve(process.cwd(),'../../supabase/migrations/20261210130000_live_video_lifecycle.sql'),'utf8');
  await db.exec(sql);await db.exec(sql);
},60000);
beforeEach(async()=>{
  await seedAdministration(db);
  vi.stubEnv('ZOOM_VIDEO_WEBHOOK_SECRET_TOKEN',secret);vi.stubEnv('ZOOM_WEBHOOK_SECRET_TOKEN','secreto_meeting_distinto');vi.stubEnv('ZOOM_VIDEO_ACCOUNT_ID','cuenta_sintetica');
  const adapter=administrationClient(db);rpc=vi.fn(adapter.rpc);
  mocked.client={...adapter,rpc,auth:{getUser:async(token:string)=>({data:{user:{id:token.split('.')[0]}},error:null})}};
  vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:qa.teacher} as never);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
afterAll(async()=>db?.close());
it('confirma el mismo ID en Academy y el snapshot de Hub sin tocar preparación ni credenciales',async()=>{
  const before=(await db.query('select to_jsonb(s) as studio,to_jsonb(v) as video,to_jsonb(b) as binding from live_studio_state s join live_video_credentials v using(session_id) join hybrid_publication_live_sessions b using(session_id) where session_id=$1',[qa.session])).rows;
  expect((await state()).status).toBe('scheduled');
  const response=await POST(signed(input()));expect(response.status).toBe(200);
  expect(await response.json()).toEqual({received:true});
  expect(await state()).toEqual({status:'live',admin_revision:1});
  const page=await detail(new NextRequest('https://academy.test/api/qa-escuela/live/'+qa.session),{params:Promise.resolve({orgSlug:'qa-escuela',sessionId:qa.session})});
  const academy=await page.json();expect(academy).toMatchObject({session:{id:qa.session,status:'live'},canManage:true});
  expect(sessionStatusLabel(academy.session)).toBe('En vivo');
  const modern=await snapshot();expect(modern.status).toBe(200);
  expect(await modern.json()).toMatchObject({snapshot:{session_id:qa.session,session_status:'live',can_manage:true}});
  expect((await (await snapshot(false)).json()).snapshot).not.toHaveProperty('session_status');
  const after=(await db.query('select to_jsonb(s) as studio,to_jsonb(v) as video,to_jsonb(b) as binding from live_studio_state s join live_video_credentials v using(session_id) join hybrid_publication_live_sessions b using(session_id) where session_id=$1',[qa.session])).rows;
  expect(after).toEqual(before);
});
it('emitir el acceso del SDK conserva scheduled hasta la confirmación del proveedor',async()=>{
  for(const [key,value] of Object.entries({ZOOM_VIDEO_SDK_KEY:'sdk_sintetica',ZOOM_VIDEO_SDK_SECRET:'sdk_secreto',ZOOM_VIDEO_API_KEY:'api_sintetica',ZOOM_VIDEO_RECORDING_PRIVACY_APPROVED:'true'}))vi.stubEnv(key,value);
  const request=new NextRequest('https://academy.test/api/auth/live/studio',{method:'POST',headers:{Authorization:`Bearer ${qa.teacher}.qa.signature`,'X-Soflia-Studio-Recording-Notice':'1'},body:JSON.stringify({organization_slug:'qa-escuela',session_id:qa.session,operation:{type:'zoom'}})});
  expect((await studio(request)).status).toBe(200);expect((await state()).status).toBe('scheduled');
});
it('vincula el inicio y el fin sin clave personalizada por el nombre registrado de la cuenta', async () => {
  expect((await POST(signed(deliveryWithoutSessionKey()))).status).toBe(200);
  expect((await state()).status).toBe('live');

  expect((await POST(signed(deliveryWithoutSessionKey('session.ended', true)))).status).toBe(200);
  expect((await state()).status).toBe('ended');
  const { rows } = await db.query(
    'select provider_instance_id, ended_at is not null as ended from live_video_lifecycle where session_id=$1',
    [qa.session],
  );
  expect(rows).toEqual([{ provider_instance_id: 'instancia_qa', ended: true }]);
});
it('rechaza cuenta y nombre ajenos antes de aplicar un evento sin clave personalizada', async () => {
  const delivery = deliveryWithoutSessionKey();
  const foreignAccount = {
    ...delivery,
    payload: { ...delivery.payload, account_id: 'cuenta_ajena' },
  };
  expect((await POST(signed(foreignAccount))).status).toBe(403);
  delivery.payload.object.session_name = 'aula_ajena';
  expect((await POST(signed(delivery))).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
  expect((await state()).status).toBe('scheduled');
});
it('distingue una clave vacía de una clave proporcionada inválida', async () => {
  const delivery = input();
  delivery.payload.object.session_key = 'identificador_inválido';
  expect((await POST(signed(delivery))).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  expect((await state()).status).toBe('scheduled');

  delivery.payload.object.session_key = '';
  expect((await POST(signed(delivery))).status).toBe(200);
  expect((await state()).status).toBe('live');
});
it.each(['missing','tampered','expired','meeting-secret'])('rechaza firma %s antes de escribir',async kind=>{
  const body=input();let request=signed(body);
  if(kind==='missing')request=new NextRequest(request.url,{method:'POST',body:JSON.stringify(body)});
  if(kind==='tampered')request=new NextRequest(request.url,{method:'POST',headers:request.headers,body:JSON.stringify({...body,event:'session.ended'})});
  if(kind==='expired')request=signed(body,String(Math.floor(Date.now()/1000)-301));
  if(kind==='meeting-secret')request=signed(body,undefined,'secreto_meeting_distinto');
  expect((await POST(request)).status).toBe(401);expect(rpc).not.toHaveBeenCalled();expect((await state()).status).toBe('scheduled');
});
it.each(['account','name','key','provider','organization'])('rechaza identidad de aula/cuenta inválida: %s',async kind=>{
  const body=input();
  if(kind==='account')body.payload.account_id='cuenta_ajena';
  if(kind==='name')body.payload.object.session_name='aula_ajena';
  if(kind==='key')body.payload.object.session_key=qaId(99);
  if(kind==='provider')await db.query("update live_sessions set video_provider='zoom-meeting' where id=$1",[qa.session]);
  if(kind==='organization')await db.query('update organizations set is_active=false where id=$1',[qa.org]);
  expect((await POST(signed(body))).status).toBe(kind==='key'?404:403);
  expect((await state()).status).toBe('scheduled');
});
it('duplica sin incrementar la revisión y no reabre después de un cierre',async()=>{
  expect((await POST(signed(input()))).status).toBe(200);await POST(signed(input()));
  expect(await state()).toEqual({status:'live',admin_revision:1});
  await POST(signed(input('session.ended')));await POST(signed(input('session.ended')));await POST(signed(input()));
  expect(await state()).toEqual({status:'ended',admin_revision:2});
  expect((await db.query('select count(*)::int as count from live_video_lifecycle')).rows[0].count).toBe(1);
  expect((await (await snapshot()).json()).snapshot.session_status).toBe('ended');
});
it('un fin que llega antes del inicio crea una marca terminal idempotente',async()=>{
  await POST(signed(input('session.ended')));await POST(signed(input()));
  expect(await state()).toEqual({status:'ended',admin_revision:1});
});
it('el cierre tardío de la instancia anterior no cierra la instancia vigente',async()=>{
  await POST(signed(input('session.started','primera',start)));
  await POST(signed(input('session.started','segunda',later)));
  await POST(signed(input('session.ended','primera',start)));
  expect((await state()).status).toBe('live');
  await POST(signed(input('session.ended','segunda',later)));
  expect((await state()).status).toBe('ended');
});
it.each(['ended','cancelled'])('no reabre el estado académico %s ante otra instancia',async status=>{
  await db.query('update live_sessions set status=$1 where id=$2',[status,qa.session]);
  await POST(signed(input()));expect((await state()).status).toBe(status);
});
it('valida fechas, relación temporal y coherencia de la misma instancia',async()=>{
  const body=input('session.ended');body.payload.object.end_time=new Date(Date.parse(start)-1000).toISOString();
  expect((await POST(signed(body))).status).toBe(400);expect((await state()).status).toBe('scheduled');
  await POST(signed(input()));
  expect((await POST(signed(input('session.started','instancia_qa',later)))).status).toBe(400);
});
it('solo responde el reto firmado con el secreto Video SDK y falla si falta configuración',async()=>{
  const response=await POST(signed({event:'endpoint.url_validation',payload:{plainToken:'reto_sintetico'}}));
  expect(await response.json()).toEqual({plainToken:'reto_sintetico',encryptedToken:createHmac('sha256',secret).update('reto_sintetico').digest('hex')});
  vi.stubEnv('ZOOM_VIDEO_WEBHOOK_SECRET_TOKEN','');expect((await POST(signed(input()))).status).toBe(503);
});
it('errores de persistencia no simulan éxito ni filtran mensajes internos',async()=>{
  rpc.mockResolvedValueOnce({data:null,error:{message:'detalle_privado'}});
  const response=await POST(signed(input()));expect(response.status).toBe(503);
  expect(JSON.stringify(await response.json())).not.toContain('detalle_privado');
  expect((await state()).status).toBe('scheduled');
});
it('niega el RPC y el registro a participantes aunque conozcan el ID',async()=>{
  await db.exec('reset role;set role authenticated');
  try{
    await expect(db.query('select live_apply_video_lifecycle($1,$2,$3,$4,$5)',[qa.session,'cuenta_sintetica','qa_aula','forjada',start])).rejects.toThrow(/permission denied/i);
    await expect(db.query('select * from live_video_lifecycle')).rejects.toThrow(/permission denied/i);
  }finally{await db.exec('reset role;set role service_role');}
});
