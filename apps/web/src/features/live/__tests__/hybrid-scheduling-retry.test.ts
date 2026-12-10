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
const id='20000000-0000-4000-8000-000000000061';
const template='20000000-0000-4000-8000-000000000062';
const input=scheduleSchema.parse({request_id:id,course_id:id,title:'Plantilla sintética',starts_at:'2099-01-15T16:30:00.000Z',duration_minutes:90});
const payload=scheduleSchema.omit({request_id:true}).parse(input);
const hash=createHash('sha256').update(JSON.stringify({...payload,publication:id,template})).digest('hex');
afterEach(()=>{vi.clearAllMocks();});
it.each(['pending','uncertain','completed'])('la reserva general en estado %s no vuelve a copiar assets ni crear Video SDK',async(state)=>{
  const session={id,video_provider:'zoom-video'};
  const builder=(data:unknown)=>({select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    maybeSingle:async()=>({data,error:null}),single:async()=>({data,error:null}),insert:async()=>({data:null,error:{code:'23505'}})});
  const db={from:vi.fn((table:string)=>builder(table==='courses'?{id,instructor_id:id,hybrid_organization_id:id}
    :table==='live_scheduling_requests'?{payload_hash:hash,state,session_id:state==='completed'?id:null}:session))};
  const stageAssets=vi.fn();
  const attempt=scheduleSession({db,canTeach:true,orgId:id,userId:id} as never,input,{publicationId:id,templateId:template,state:{} as never,stageAssets});
  if(state==='completed') expect(await attempt).toEqual({session});else await expect(attempt).rejects.toMatchObject({status:409});
  expect(stageAssets).not.toHaveBeenCalled();expect(prepareVideoSession).not.toHaveBeenCalled();
});
