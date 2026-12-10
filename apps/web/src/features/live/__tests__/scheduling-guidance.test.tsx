import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InstructorScheduleForm } from '../InstructorForms';
import { HybridPublicationWorkspace } from '../HybridPublicationWorkspace';
import fixture from '@/lib/course-import/contracts/fixtures/hybrid-package-v2.json';
import es from '../../../../public/locales/es/instructor.json';
import en from '../../../../public/locales/en/instructor.json';
import pt from '../../../../public/locales/pt/instructor.json';
const navigation=vi.hoisted(()=>({search:''}));
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams(navigation.search)}));
const courseId='20000000-0000-4000-8000-000000000051';
const otherCourse='20000000-0000-4000-8000-000000000052';
const sessionId='20000000-0000-4000-8000-000000000053';
const requestId='20000000-0000-4000-8000-000000000054';
const start='2099-01-15T16:30:24.123Z';
const templateId=fixture.session_preparations[0].session_id;
const guide=()=>({kind:'hybrid',courseId,publicationId:fixture.source.publication_id,revision:fixture.source.revision,
  enabled:true,isAdmin:false,canSchedule:true,hasMoreSessions:false,
  templates:[{id:templateId,title:'Taller sintético',minutes:90,sessionId:null as string|null,
    reservation:null as null|{requestId:string;startsAt:string;canResume:boolean}}],
  sessions:[] as Array<{id:string;title:string;startsAt:string;status:string;canManage:boolean;assignedToYou:boolean}>,
});
function mount(child:React.ReactNode) {
  return render(<SWRConfig value={{provider:()=>new Map(),dedupingInterval:0,revalidateOnFocus:false,shouldRetryOnError:false}}>{child}</SWRConfig>);
}
function form() {
  const schedule=vi.fn(async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();});
  const view=mount(<InstructorScheduleForm orgSlug="soflia" busy={false} error="" notice="" schedule={schedule}
    courses={[{id:courseId,title:'Taller IA',instructor_id:'instructor'},{id:otherCourse,title:'Curso normal',instructor_id:'instructor'}]} />);
  fireEvent.change(screen.getByLabelText('Curso'),{target:{value:courseId}});
  return {schedule,...view};
}
beforeEach(()=>{navigation.search='';});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('guía al curso híbrido hacia la revisión y plantilla correctas sin enviar el formulario general',async()=>{
  const fetcher=vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST') throw new Error('No debe programar desde el formulario general');
    return Response.json(url.endsWith('/calendar')?{connected:[]}:guide());
  });
  vi.stubGlobal('fetch',fetcher);const {schedule}=form();
  expect(await screen.findByRole('link',{name:'Programar desde esta plantilla'})).toHaveAttribute('href',
    `/soflia/instructor/hybrid?publication=${fixture.source.publication_id}#template-${templateId}`);
  expect(screen.queryByLabelText('Título')).toBeNull();
  expect(screen.queryByRole('button',{name:'Programar sesión en SofLIA Hub'})).toBeNull();
  fireEvent.submit(screen.getByRole('form',{name:'Nueva sesión'}));
  expect(schedule).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.every(([,options])=>options?.method!=='POST')).toBe(true);
});

it.each([true,false])('conserva una sesión histórica y ajusta navegación al permiso %s',async(canManage)=>{
  const linked=guide();linked.templates[0].sessionId=sessionId;
  linked.sessions=[{id:sessionId,title:'Sesión histórica',startsAt:'2000-01-01T10:00:00Z',status:'ended',canManage,assignedToYou:canManage}];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.endsWith('/calendar')?{connected:[]}:linked)));
  form();await screen.findByText(/Esta plantilla ya tiene una sesión vinculada/);
  expect(screen.getByText(/Para otra reunión, se necesita otra plantilla aprobada/)).toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Programar desde esta plantilla'})).toBeNull();
  if(canManage) expect(screen.getByRole('link',{name:'Ver sesión vinculada'})).toHaveAttribute('href',`/soflia/instructor/in-live/${sessionId}`);
  else {expect(screen.queryByRole('link',{name:'Ver sesión vinculada'})).toBeNull();expect(screen.getByText(/La sesión está asignada a otro instructor/)).toBeInTheDocument();}
});

it('explica aprobación pendiente sin ofrecer una programación alternativa',async()=>{
  const pending={...guide(),publicationId:null,canSchedule:false,templates:[]};
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.endsWith('/calendar')?{connected:[]}:pending)));
  const {schedule}=form();await screen.findByText(/Aún no hay una revisión aprobada/);
  fireEvent.submit(screen.getByRole('form',{name:'Nueva sesión'}));expect(schedule).not.toHaveBeenCalled();
});

it.each(['disabled','inactive'])('explica el bloqueo %s y conserva el formulario general bloqueado',async(reason)=>{
  const blocked={...guide(),enabled:reason!=='disabled',canSchedule:false};
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.endsWith('/calendar')?{connected:[]}:blocked)));
  const {schedule}=form();await screen.findByText(reason==='disabled'?/La programación de talleres híbridos no está disponible/:/un administrador debe activar la revisión/);
  expect(screen.queryByRole('link',{name:'Programar desde esta plantilla'})).toBeNull();
  fireEvent.submit(screen.getByRole('form',{name:'Nueva sesión'}));expect(schedule).not.toHaveBeenCalled();
});

it('mantiene las mismas claves de guía y traducciones no vacías en ES, EN y PT',()=>{
  const keys=(value:Record<string,unknown>,prefix=''):string[]=>Object.entries(value).flatMap(([key,entry])=>
    typeof entry==='object'&&entry!==null?keys(entry as Record<string,unknown>,prefix+key+'.'):[prefix+key]);
  for(const copy of [en.hybridScheduling,pt.hybridScheduling])expect(keys(copy).sort()).toEqual(keys(es.hybridScheduling).sort());
  const strings=(value:Record<string,unknown>):string[]=>Object.values(value).flatMap(entry=>
    typeof entry==='object'&&entry!==null?strings(entry as Record<string,unknown>):[String(entry)]);
  for(const copy of [es.hybridScheduling,en.hybridScheduling,pt.hybridScheduling])expect(strings(copy).every(value=>value.trim().length>0)).toBe(true);
});

it('falla cerrada al cargar y permite refrescar sin mutaciones',async()=>{
  let failed=true;
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.endsWith('/calendar')?Response.json({connected:[]}):failed
    ?Response.json({error:'Fallo sintético'},{status:503}):Response.json(guide())));
  const {schedule}=form();await screen.findByRole('alert');
  fireEvent.submit(screen.getByRole('form',{name:'Nueva sesión'}));expect(schedule).not.toHaveBeenCalled();
  failed=false;fireEvent.click(screen.getByRole('button',{name:'Actualizar estado'}));
  await screen.findByRole('link',{name:'Programar desde esta plantilla'});
});

it('una respuesta tardía de otro curso no sustituye el diagnóstico ni habilita el flujo equivocado',async()=>{
  let finish:(response:Response)=>void=()=>{};
  vi.stubGlobal('fetch',vi.fn((url:string)=>url.endsWith('/calendar')?Promise.resolve(Response.json({connected:[]}))
    :url.includes(otherCourse)?Promise.resolve(Response.json({kind:'standard',courseId:otherCourse}))
    :new Promise<Response>(resolve=>{finish=resolve;})));
  form();await screen.findByRole('status');
  fireEvent.change(screen.getByLabelText('Curso'),{target:{value:otherCourse}});
  await waitFor(()=>expect(screen.getByRole('button',{name:'Programar sesión en SofLIA Hub'})).toBeEnabled());
  finish(Response.json(guide()));
  await waitFor(()=>expect(screen.queryByRole('link',{name:'Programar desde esta plantilla'})).toBeNull());
  expect(screen.getByRole('button',{name:'Programar sesión en SofLIA Hub'})).toBeEnabled();
});

it('abre la revisión solicitada y retoma la misma reserva tras recargar sin perder precisión del horario',async()=>{
  navigation.search=`publication=${fixture.source.publication_id}`;
  const reserved=guide();reserved.templates[0].reservation={requestId,startsAt:start,canResume:true};
  const base='/api/soflia/business/hybrid-publications';const endpoint=`${base}/${fixture.source.publication_id}`;
  let committed=false;let release:()=>void=()=>{};
  const fetcher=vi.fn(async(url:string,options:RequestInit={})=>{
    if(options.method==='POST') {await new Promise<void>(resolve=>{release=resolve;});committed=true;return Response.json({linkedSessionId:sessionId});}
    if(url.endsWith('/scheduling')) return Response.json(committed?{...reserved,templates:[{...reserved.templates[0],sessionId}],
      sessions:[{id:sessionId,title:'Sesión confirmada',startsAt:start,status:'scheduled',canManage:true,assignedToYou:true}]}:reserved);
    if(url===base) return Response.json({publications:[{publication_id:fixture.source.publication_id,title:'Taller IA',revision:1,status:'APPROVED'}]});
    return Response.json({publication:fixture,status:'APPROVED',sessions:committed?[{template_id:templateId,session_id:sessionId}]:[],
      courseId,canReview:false,canSchedule:true,canActivate:false});
  });
  vi.stubGlobal('fetch',fetcher);const view=mount(<HybridPublicationWorkspace orgSlug="soflia" />);
  const retry=await screen.findByRole('button',{name:'Consultar o reintentar programación'});
  const input=view.container.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
  expect(input).toBeDisabled();fireEvent.submit(input.form!);fireEvent.submit(input.form!);
  await waitFor(()=>expect(fetcher.mock.calls.filter(([,options])=>options?.method==='POST')).toHaveLength(1));
  expect(fetcher).toHaveBeenCalledWith(`${endpoint}/schedule`,expect.objectContaining({body:JSON.stringify({templateId,requestId,startsAt:start}),method:'POST'}));
  expect(retry).toBeDisabled();release();
  expect(await screen.findByRole('link',{name:'Ver sesión programada'})).toHaveAttribute('href',`/soflia/instructor/in-live/${sessionId}`);
  expect(screen.queryByRole('button',{name:'Programar sesión'})).toBeNull();
});

it.each([false,true])('una reserva ajena o vencida no ofrece una solicitud nueva (vencida: %s)',async(expired)=>{
  navigation.search=`publication=${fixture.source.publication_id}`;const reserved=guide();
  reserved.templates[0].reservation={requestId,startsAt:expired?'2000-01-01T10:00:00Z':start,canResume:expired};
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.endsWith('/scheduling')?Response.json(reserved)
    :url.endsWith('/hybrid-publications')?Response.json({publications:[]})
    :Response.json({publication:fixture,status:'APPROVED',sessions:[],courseId,canReview:false,canSchedule:true,canActivate:false})));
  mount(<HybridPublicationWorkspace orgSlug="soflia" />);
  await screen.findByText(expired?/La fecha reservada ya pasó/:/La reserva pertenece a otro instructor o revisión/);
  expect(screen.queryByRole('button',{name:'Programar sesión'})).toBeNull();
});

it('un vínculo fuera del historial acotado no inventa falta de permisos ni ofrece otra programación',async()=>{
  navigation.search=`publication=${fixture.source.publication_id}`;const linked=guide();
  linked.templates[0].sessionId=sessionId;linked.hasMoreSessions=true;
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.endsWith('/scheduling')?Response.json(linked)
    :url.endsWith('/hybrid-publications')?Response.json({publications:[]})
    :Response.json({publication:fixture,status:'APPROVED',sessions:[{template_id:templateId,session_id:sessionId}],courseId,canReview:false,canSchedule:true,canActivate:false})));
  mount(<HybridPublicationWorkspace orgSlug="soflia" />);
  await screen.findByText(/Actualiza el estado o consulta el historial/);
  expect(screen.queryByText(/La sesión está asignada a otro instructor/)).toBeNull();
  expect(screen.getByRole('link',{name:'Consultar el historial de sesiones'})).toHaveAttribute('href','/soflia/instructor/in-live');
  expect(screen.queryByRole('button',{name:'Programar sesión'})).toBeNull();
});
