import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import es from '../../../../public/locales/es/instructor.json';
import { LiveSessionDetails } from '../LiveSessionDetails';
import { SessionAdministrationPanel, SessionAudiencePanel } from "../session-management";
import { sessionAdministrationSchema, sessionLocalInstant, type SessionAdministration } from '../session-administration.contract';
import { setLiveDateTime } from './live-date-time.fixture';

vi.mock('../recordings/RecordingPanel',()=>({RecordingPanel:()=>null}));
// Resuelve claves de es.json e interpola {{valor}} como i18next.
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,options?:Record<string,unknown>)=>{
  const value=key.split('.').reduce<unknown>((node,part)=>(node as Record<string,unknown>)?.[part],es) || key;
  return typeof value==='string' ? value.replace(/\{\{(\w+)\}\}/g,(match,name:string)=>options?.[name]===undefined ? match : String(options[name])) : value;
},i18n:{language:'es'}})}));
const endpoint='/api/qa/live/51000000-0000-4000-8000-000000000009';
const next='51000000-0000-4000-8000-000000000005';
const original='51000000-0000-4000-8000-000000000004';
let data: SessionAdministration;
let conflict=false;
const saved=vi.fn().mockResolvedValue(undefined);
const fetcher=vi.fn(async (_url: unknown,init?:RequestInit)=>({ok:!conflict || init?.method!=='PATCH',json:async()=>init?.method==='PATCH' ? conflict ? {error:'La sesión cambió. Recarga los datos.'} : {session:{id:'misma'}} : data}));
beforeEach(()=>{
  data={revision:3,instructor_id:original,starts_at:'2026-12-08T14:20:00Z',duration_minutes:90,course_instructor_name:'Alex sintético',session_instructor_name:'Anterior QA',blocked_reason:null,
    instructors:[{user_id:next,name:'Alex sintético'},{user_id:original,name:'Anterior QA'}],instructor_total:2,history:[]};
  conflict=false;vi.clearAllMocks();vi.stubGlobal('fetch',fetcher);
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
function panel(){return render(<SWRConfig value={{provider:()=>new Map(),dedupingInterval:0,errorRetryCount:0}}><SessionAdministrationPanel endpoint={endpoint} onSaved={saved}/></SWRConfig>);}
it('exige confirmación humana y envía únicamente instructor y versión observados',async()=>{
  panel();await screen.findByLabelText('Instructor activo y habilitado');
  fireEvent.change(screen.getByLabelText('Instructor activo y habilitado'),{target:{value:next}});
  fireEvent.click(screen.getByRole('button',{name:'Cambiar instructor de la sesión'}));
  expect(fetcher.mock.calls.filter(([,options])=>options?.method==='PATCH')).toHaveLength(0);
  expect(screen.getByText('Cambiar instructor de la sesión: Anterior QA → Alex sintético')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Confirmar cambio'}));
  await screen.findByText(/Cambio guardado y auditado/);
  const writes=fetcher.mock.calls.filter(([,options])=>options?.method==='PATCH');
  expect(writes).toHaveLength(1);
  expect(JSON.parse(String(writes[0][1]?.body))).toEqual({action:'reassign',expected_revision:3,instructor_id:next});
  expect(saved).toHaveBeenCalledOnce();
});
it('muestra zona y convierte CDMX a un instante UTC sin alterar duración',async()=>{
  panel();await screen.findByLabelText('Nueva fecha y hora');
  setLiveDateTime(screen.getByLabelText('Nueva fecha y hora'),'2099-12-10T08:43');
  fireEvent.click(screen.getByRole('button',{name:'Reprogramar sesión'}));
  expect(screen.getByRole('group',{name:'Confirmar cambio de sesión'})).toHaveTextContent('America/Mexico_City');
  fireEvent.click(screen.getByRole('button',{name:'Confirmar cambio'}));
  await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
  const write=fetcher.mock.calls.find(([,options])=>options?.method==='PATCH');
  expect(JSON.parse(String(write?.[1]?.body))).toEqual({action:'reschedule',expected_revision:3,starts_at:'2099-12-10T14:43:00.000Z',time_zone:'America/Mexico_City'});
});
it('conserva el conflicto visible, permite recargar y no muestra éxito falso',async()=>{
  conflict=true;panel();await screen.findByLabelText('Instructor activo y habilitado');
  fireEvent.change(screen.getByLabelText('Instructor activo y habilitado'),{target:{value:next}});
  fireEvent.click(screen.getByRole('button',{name:'Cambiar instructor de la sesión'}));
  fireEvent.click(screen.getByRole('button',{name:'Confirmar cambio'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('La sesión cambió');
  expect(saved).not.toHaveBeenCalled();expect(screen.queryByText(/Cambio guardado/)).not.toBeInTheDocument();
  data={...data,revision:4};fireEvent.click(screen.getByRole('button',{name:'Recargar datos'}));
  await waitFor(()=>expect(screen.queryByRole('group',{name:'Confirmar cambio de sesión'})).not.toBeInTheDocument());
});
it.each(['state','activity','provider','calendar'] as const)('explica bloqueo %s y no ofrece editar',async reason=>{
  data.blocked_reason=reason;panel();
  expect(await screen.findByText(es.sessionAdmin.blocked[reason])).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Reprogramar sesión'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Cambiar instructor de la sesión'})).not.toBeInTheDocument();
});
it('rechaza horas inexistentes, ambiguas, fechas inválidas y payloads con permisos manipulados',()=>{
  expect(sessionLocalInstant('2099-12-10T08:43','America/Mexico_City')).toBe('2099-12-10T14:43:00.000Z');
  expect(()=>sessionLocalInstant('2026-03-08T02:30','America/New_York')).toThrow('invalid');
  expect(()=>sessionLocalInstant('2026-11-01T01:30','America/New_York')).toThrow('ambiguous');
  expect(()=>sessionLocalInstant('2026-02-30T08:30','UTC')).toThrow('invalid');
  expect(sessionAdministrationSchema.safeParse({action:'reassign',expected_revision:0,instructor_id:next,role:'admin'}).success).toBe(false);
  expect(sessionAdministrationSchema.safeParse({action:'reschedule',expected_revision:0,starts_at:'2020-01-01T00:00:00Z',time_zone:'UTC'}).success).toBe(false);
});

it('ofrece cancelar invitaciones al instructor sin cancelar la sesión programada',async()=>{
  const session={id:'51000000-0000-4000-8000-000000000009',organization_id:'org',course_id:'curso',instructor_id:original,title:'Caso QA',description:'',starts_at:'2099-12-10T14:43:00Z',duration_minutes:90,status:'scheduled',created_at:'2026-12-10T00:00:00Z',zoom_meeting_id:null};
  const api=vi.fn(async(url:unknown,options?:RequestInit)=>({ok:true,json:async()=>String(url).includes('/calendar')?{connected:[]}:options?.method==='POST'?{success:true}:{session,canManage:true,isAdmin:false,isInstructor:true,hub_url:'soflia://learning-session'}}));
  vi.stubGlobal('fetch',api);
  render(<SWRConfig value={{provider:()=>new Map(),dedupingInterval:0}}><LiveSessionDetails orgSlug="qa" sessionId={session.id} instructor/></SWRConfig>);
  fireEvent.click(await screen.findByRole('button',{name:'Cancelar invitación de calendario'}));
  await waitFor(()=>expect(api.mock.calls.some(([,options])=>options?.body===JSON.stringify({type:'cancel-invitation'}))).toBe(true));
  expect(api.mock.calls.some(([,options])=>options?.body===JSON.stringify({status:'cancelled'}))).toBe(false);
  expect(screen.queryByRole('heading',{name:'Administrar esta sesión'})).not.toBeInTheDocument();
});


const audienceBase = { mode: 'course', revision: 2, closed: false, user_ids: [] as string[], team_ids: [] as string[],
  users: [{ id: next, name: 'Persona QA' }], teams: [{ id: original, name: 'Equipo QA' }],
  selected_users: [] as { id: string; name: string }[], selected_teams: [] as { id: string; name: string }[], has_more: false };
const membersBase = { total: 0, matching: 0, members: [] as { id: string; name: string }[], has_more: false, course_total: 0, organization_total: 4 };
function audienceApi(directory = audienceBase, members = membersBase) {
  const api = vi.fn(async (url: string, request?: RequestInit) => ({
    ok: true,
    json: async () => request?.method === 'PUT' ? { revision: directory.revision + 1 }
      : String(url).includes('/audience/members') ? members : directory,
  }));
  vi.stubGlobal('fetch', api);
  return api;
}
const audiencePanel = () => render(<SWRConfig value={{provider:()=>new Map(),dedupingInterval:0}}><SessionAudiencePanel endpoint={endpoint}/></SWRConfig>);

it('selecciona usuarios y equipos y guarda la audiencia de esta sesión', async () => {
  const api = audienceApi();
  audiencePanel();
  fireEvent.click(await screen.findByRole('radio', { name: /Usuarios y equipos elegidos/ }));
  fireEvent.click(screen.getByRole('checkbox',{ name: 'Persona QA' }));
  fireEvent.click(screen.getByRole('checkbox',{ name: 'Equipo QA' }));
  expect(screen.getByRole('button', { name: 'Quitar Persona QA' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{ name: 'Guardar acceso' }));
  expect(await screen.findByText('Acceso a la sesión actualizado.')).toBeInTheDocument();
  const put = api.mock.calls.find(([,request])=>request?.method==='PUT');
  expect(put?.[0]).toBe(endpoint+'/audience');
  expect(JSON.parse(String(put?.[1]?.body))).toEqual({ mode: 'selected', revision:2, user_ids:[next], team_ids:[original] });
  // La lista de acceso efectivo se vuelve a consultar tras guardar.
  expect(api.mock.calls.filter(([url]) => String(url).includes('/audience/members')).length).toBeGreaterThan(1);
});

it('quita una selección guardada desde su etiqueta y guarda la lista sin ella', async () => {
  const api = audienceApi({ ...audienceBase, mode: 'selected', user_ids: [next], selected_users: [{ id: next, name: 'Persona QA' }] });
  audiencePanel();
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar Persona QA' }));
  expect(screen.getByText(es.sessionAudience.noneSelected)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar acceso' }));
  await screen.findByText('Acceso a la sesión actualizado.');
  const put = api.mock.calls.find(([,request])=>request?.method==='PUT');
  expect(JSON.parse(String(put?.[1]?.body))).toEqual({ mode: 'selected', revision: 2, user_ids: [], team_ids: [] });
});

it('advierte cuando nadie tiene el curso asignado y nadie puede entrar', async () => {
  audienceApi();
  audiencePanel();
  expect(await screen.findByText(es.sessionAudience.courseEmpty)).toBeInTheDocument();
  expect(await screen.findByText(es.sessionAudience.members.empty)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Guardar acceso' })).toBeDisabled();
});

it('muestra quién tiene acceso según la configuración guardada', async () => {
  audienceApi({ ...audienceBase, mode: 'organization' }, { ...membersBase, total: 2, matching: 2, organization_total: 2,
    members: [{ id: next, name: 'Persona QA' }, { id: original, name: 'Ana Lucía Pérez' }] });
  audiencePanel();
  const list = await screen.findByRole('heading', { name: es.sessionAudience.members.title });
  expect(list).toBeInTheDocument();
  expect(await screen.findByText('Ana Lucía Pérez')).toBeInTheDocument();
  expect(screen.getByText('AL')).toBeInTheDocument();
  expect(screen.queryByText(es.sessionAudience.courseEmpty)).not.toBeInTheDocument();
  expect(screen.getByRole('radio', { name: /Toda la organización/ })).toBeChecked();
});

it('muestra a un administrador la gestión de participantes aunque no sea el instructor', async () => {
  const session={id:'51000000-0000-4000-8000-000000000009',organization_id:'org',course_id:'curso',instructor_id:original,title:'Taller Architect',description:'',starts_at:'2099-12-10T14:43:00Z',duration_minutes:90,status:'scheduled',created_at:'2026-12-10T00:00:00Z',zoom_meeting_id:null,course_instructor_name:'Anterior QA',session_instructor_name:'Anterior QA'};
  vi.stubGlobal('fetch', vi.fn(async (url: unknown) => ({ ok: true, json: async () => {
    const path = String(url);
    if (path.includes('/administration')) return data;
    if (path.includes('/audience/members')) return membersBase;
    if (path.includes('/audience')) return audienceBase;
    return { session, canManage: false, canJoin: true, isAdmin: true, isInstructor: false, hub_url: 'soflia://learning-session' };
  } })));
  render(<SWRConfig value={{provider:()=>new Map(),dedupingInterval:0}}><LiveSessionDetails orgSlug="qa" sessionId={session.id} instructor/></SWRConfig>);
  expect(await screen.findByRole('heading', { name: es.sessionAudience.title })).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'Administrar esta sesión' })).toBeInTheDocument();
  expect(await screen.findByText(es.sessionAudience.courseEmpty)).toBeInTheDocument();
});
