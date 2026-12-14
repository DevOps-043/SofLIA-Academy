// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { scheduleSession } from '../services/schedule.service';
import { scheduleSchema } from '../schemas';
import { prepareVideoSession } from '../video-sdk.server';
vi.mock('../video-sdk.server',()=>({videoProviderForNewSession:()=> 'zoom-video',prepareVideoSession:vi.fn(),videoRequest:vi.fn(),videoSessionPath:vi.fn()}));
vi.mock('../zoom.server',()=>({zoomRequest:vi.fn()}));
vi.mock('../recordings/platform-hosts.server',()=>({claimPlatformHost:vi.fn(),verifyAutomaticRecording:vi.fn(),preflightRecordingHost:vi.fn()}));
vi.mock('@/lib/utils/logger',()=>({logger:{error:vi.fn()}}));
const id='20000000-0000-4000-8000-000000000071';
const source='20000000-0000-4000-8000-000000000072';
const input=scheduleSchema.parse({request_id:id,course_id:id,title:'Reimpartición sintética',starts_at:'2099-01-15T16:30:00.000Z',duration_minutes:90});
const payload=scheduleSchema.omit({request_id:true}).parse(input);
const hash=createHash('sha256').update(JSON.stringify({...payload,repeat_source:source})).digest('hex');
afterEach(()=>{vi.clearAllMocks();});

function database(state:string,payloadHash=hash){
  const session={id,video_provider:'zoom-video'};
  const updates:unknown[]=[];
  const builder=(table:string)=>{
    const chain={select:vi.fn(()=>chain),eq:vi.fn(()=>chain),is:vi.fn(()=>chain),
      update:vi.fn((values:unknown)=>{updates.push(values);return chain;}),
      insert:async()=>({data:null,error:{code:'23505'}}),
      maybeSingle:async()=>({data:table==='courses'?{id,instructor_id:id,hybrid_organization_id:null}
        :table==='live_scheduling_requests'?(updates.length?{id}:{payload_hash:payloadHash,state,session_id:null}):session,error:null}),
      single:async()=>({data:session,error:null})};
    return chain;
  };
  const rpc=vi.fn(async()=>({data:session,error:null}));
  return {db:{from:vi.fn(builder),rpc},updates,rpc,session};
}

it('reintenta con el mismo identificador una reimpartición fallida antes de crear el video',async()=>{
  const {db,updates,rpc,session}=database('failed');
  vi.mocked(prepareVideoSession).mockResolvedValue({remoteId:'remoto',password:'clave',account:'cuenta'} as never);
  const stageAssets=vi.fn(async()=>['org/nueva/archivo.pdf']);
  const result=await scheduleSession({db,canTeach:true,orgId:id,userId:id} as never,input,undefined,{sourceId:source,sourceRevision:3,stageAssets});
  expect(result).toEqual({session});
  expect(updates).toContainEqual({state:'pending'});
  expect(stageAssets).toHaveBeenCalledOnce();expect(prepareVideoSession).toHaveBeenCalledWith(id);
  expect(rpc).toHaveBeenCalledWith('live_finalize_repeat_video_session',expect.objectContaining({p_source:source,p_expected:3,p_assets:['org/nueva/archivo.pdf']}));
});

it.each([
  ['pending','sigue en curso'],
  ['uncertain','requiere revisión'],
])('una reimpartición en estado %s no vuelve a copiar archivos ni crear video',async(state,message)=>{
  const {db}=database(state);
  const stageAssets=vi.fn();
  await expect(scheduleSession({db,canTeach:true,orgId:id,userId:id} as never,input,undefined,{sourceId:source,sourceRevision:3,stageAssets}))
    .rejects.toMatchObject({status:409,message:expect.stringContaining(message)});
  expect(stageAssets).not.toHaveBeenCalled();expect(prepareVideoSession).not.toHaveBeenCalled();
});

it('una sesión normal fallida conserva el bloqueo y pide verificar antes de reintentar',async()=>{
  const {db}=database('failed',createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
  await expect(scheduleSession({db,canTeach:true,orgId:id,userId:id} as never,input)).rejects.toMatchObject({status:409,message:expect.stringContaining('requiere revisión')});
  expect(prepareVideoSession).not.toHaveBeenCalled();
});
