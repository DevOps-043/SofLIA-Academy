import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig, useSWRConfig } from 'swr';
import { LiveSessionDetails } from '../LiveSessionDetails';
import type { LiveSession } from '../types';
vi.mock('../recordings/RecordingPanel',()=>({RecordingPanel:()=>null}));
vi.mock('react-i18next',()=>({useTranslation:()=>({
  t:(key:string,options?:string|{defaultValue?:string})=>typeof options==='string'?options:options?.defaultValue??key,
  i18n:{language:'es'},
})}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('Academy pasa de horario sin iniciar a En vivo y permite finalizar tras confirmar el proveedor',async()=>{
  const id='51000000-0000-4000-8000-000000000009';
  const url=`/api/qa/live/${id}?scope=mine`;
  let session:LiveSession={id,organization_id:'qa',course_id:'curso',instructor_id:'docente',title:'Actividad de aula sintética',description:'',starts_at:new Date(Date.now()-60000).toISOString(),duration_minutes:90,status:'scheduled',created_at:new Date().toISOString(),zoom_meeting_id:null,video_provider:'zoom-video'};
  const api=vi.fn(async(request:unknown,options?:RequestInit)=>({ok:true,json:async()=>{
    if(options?.method==='PATCH'){session={...session,status:'ended'};return {session};}
    if(String(request).includes('/calendar'))return {connected:[]};
    return {session,canManage:true,canRepeat:session.status==='ended',isAdmin:false,isInstructor:true,hub_url:'soflia://learning-session'};
  }}));vi.stubGlobal('fetch',api);
  function Refresh(){const {mutate}=useSWRConfig();return <button onClick={()=>void mutate(url)}>Actualizar QA</button>;}
  render(<SWRConfig value={{provider:()=>new Map(),dedupingInterval:0}}><Refresh/><LiveSessionDetails orgSlug="qa" sessionId={id} instructor/></SWRConfig>);
  expect(await screen.findByText('Reunión · Horario en curso · sin iniciar')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Finalizar sesión'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Volver a impartir'})).not.toBeInTheDocument();
  session={...session,status:'live'};fireEvent.click(screen.getByRole('button',{name:'Actualizar QA'}));
  expect(await screen.findByText('Reunión · En vivo')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Finalizar sesión'}));
  expect(await screen.findByText('Reunión · Finalizada')).toBeInTheDocument();
  expect(await screen.findByRole('button',{name:'Volver a impartir'})).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Reprogramar en una nueva fecha'})).toBeInTheDocument();
  const write=api.mock.calls.find(([,options])=>options?.method==='PATCH');
  expect(JSON.parse(String(write?.[1]?.body))).toEqual({status:'ended'});
  expect(screen.queryByRole('button',{name:'Finalizar sesión'})).not.toBeInTheDocument();
});
