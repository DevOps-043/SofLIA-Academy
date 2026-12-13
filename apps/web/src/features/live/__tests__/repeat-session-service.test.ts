// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { repeatSession } from '../services/repeat-session.service';
import { scheduleSession } from '../services/schedule.service';
import { emptyStudioState } from '../live-studio-domain';
import type { LiveContext } from '../server';
vi.mock('../services/schedule.service',()=>({scheduleSession:vi.fn()}));
const org='51000000-0000-4000-8000-000000000001';
const actor='51000000-0000-4000-8000-000000000005';
const source='51000000-0000-4000-8000-000000000009';
const target='51000000-0000-4000-8000-000000000090';
const asset='51000000-0000-4000-8000-000000000091';
const origin=`${org}/${source}/${asset}`,destination=`${org}/${target}/${asset}`;
const input={request_id:target,starts_at:'2099-12-10T14:43:00.000Z',confirm:true};
afterEach(()=>vi.resetAllMocks());
function setup(corrupted=false) {
  const bytes=new Uint8Array([1,2,3,4]);
  const snapshot={revision:7,session:{course_id:source,title:'Aula guardada',description:'Descripción',duration_minutes:90,session_type:'meeting'},
    state:{...emptyStudioState(),materials:[{id:asset,name:'Documento',kind:'file',asset_path:origin,mime:'application/pdf',bytes:4}]}};
  const object={info:vi.fn(async()=>({data:{size:4,contentType:'application/pdf'},error:null})),
    copy:vi.fn(async()=>({data:null,error:{message:'respuesta perdida'}})),
    download:vi.fn(async(path:string)=>({data:new Blob([corrupted&&path===destination?new Uint8Array([4,3,2,1]):bytes]),error:null}))};
  const registry={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn(async()=>({data:{path:origin},error:null})),upsert:vi.fn(async()=>({data:null,error:null}))};
  const repetition={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn(async()=>({data:null,error:null}))};
  const db={rpc:vi.fn(async()=>({data:snapshot,error:null})),from:vi.fn((table:string)=>table==='live_session_repetitions'?repetition:registry),storage:{from:vi.fn(()=>object)}};
  const context={db,canTeach:true,userId:actor,orgId:org} as unknown as LiveContext;
  vi.mocked(scheduleSession).mockImplementation(async(_ctx,_body,_hybrid,repeat)=>{
    await repeat!.stageAssets();return {session:{id:target} as never};
  });
  return {context,db,snapshot,object,registry,repetition};
}
it('usa el snapshot autorizado y copia el archivo guardado, sin regeneración',async()=>{
  const {context,db,object,registry}=setup();
  expect(await repeatSession(context,source,input)).toMatchObject({session:{id:target}});
  expect(db.rpc).toHaveBeenCalledWith('live_repeat_source',{p_org:org,p_actor:actor,p_source:source});
  expect(scheduleSession).toHaveBeenCalledWith(context,expect.objectContaining({title:'Aula guardada',duration_minutes:90,request_id:target}),undefined,
    expect.objectContaining({sourceId:source,sourceRevision:7}));
  expect(object.copy).toHaveBeenCalledWith(origin,destination);
  expect(registry.upsert).toHaveBeenCalledWith({path:destination,status:'staged'},expect.objectContaining({ignoreDuplicates:true}));
  expect(object.download.mock.calls.map(([path])=>path)).toEqual([origin,destination]);
});
it('rechaza contenido distinto aunque tamaño y tipo coincidan',async()=>{
  const {context}=setup(true);
  await expect(repeatSession(context,source,input)).rejects.toMatchObject({status:503});
});
it('rechaza un archivo fuera del tenant antes de copiar',async()=>{
  const {context,snapshot,object}=setup();snapshot.state.materials[0].asset_path=`${actor}/${source}/${asset}`;
  await expect(repeatSession(context,source,input)).rejects.toMatchObject({status:409});
  expect(object.copy).not.toHaveBeenCalled();expect(scheduleSession).not.toHaveBeenCalled();
});
it('no programa si la autorización SQL cambió',async()=>{
  const {context,db,object}=setup();db.rpc.mockResolvedValue({data:null,error:{message:'LIVE_REPEAT_FORBIDDEN'}} as never);
  await expect(repeatSession(context,source,input)).rejects.toMatchObject({status:403});
  expect(scheduleSession).not.toHaveBeenCalled();expect(object.copy).not.toHaveBeenCalled();
});
it('requiere instructor, confirmación y un ID distinto de la sesión histórica',async()=>{
  const {context,db}=setup();
  await expect(repeatSession({...context,canTeach:false},source,input)).rejects.toMatchObject({status:403});
  await expect(repeatSession(context,source,{...input,confirm:false})).rejects.toThrow();
  await expect(repeatSession(context,source,{...input,request_id:source})).rejects.toMatchObject({status:400});
  expect(db.rpc).not.toHaveBeenCalled();
});
it('recupera una impartición confirmada después de su horario sin copiar ni crear otra',async()=>{
  const {context,db,repetition,object}=setup();
  repetition.maybeSingle.mockResolvedValue({data:{source_session_id:source},error:null} as never);
  const session={id:target,starts_at:'2000-01-01T00:00:00.000Z'};
  const saved={select:()=>saved,eq:()=>saved,single:async()=>({data:session,error:null})};
  db.from.mockImplementation((table:string)=>(table==='live_session_repetitions'?repetition:saved) as never);
  expect(await repeatSession(context,source,{...input,starts_at:session.starts_at})).toEqual({session});
  expect(scheduleSession).not.toHaveBeenCalled();expect(object.copy).not.toHaveBeenCalled();
  await expect(repeatSession(context,source,input)).rejects.toMatchObject({status:409});
});
