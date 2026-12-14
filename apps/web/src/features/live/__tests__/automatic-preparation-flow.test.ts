// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import fixture from '@/lib/course-import/contracts/fixtures/hybrid-package-v2.json';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import { scheduleHybridTemplate } from '../hybrid-publications.server';
import { prepareVideoSession } from '../video-sdk.server';
import { readPreparationDelivery } from '../preparation-delivery.server';
vi.mock('@/lib/course-import/admin-client',()=>({createAdminSupabase:vi.fn()}));
vi.mock('../video-sdk.server',()=>({videoProviderForNewSession:()=> 'zoom-video',prepareVideoSession:vi.fn(async()=>({remoteId:'remoto-sintetico',password:'clave',account:'cuenta'})),videoRequest:vi.fn(),videoSessionPath:(id:string)=>id}));
vi.mock('../recordings/platform-hosts.server',()=>({claimPlatformHost:vi.fn(),verifyAutomaticRecording:vi.fn(),preflightRecordingHost:vi.fn()}));
vi.mock('@/lib/utils/logger',()=>({logger:{error:vi.fn()}}));
afterEach(()=>{vi.clearAllMocks();vi.unstubAllEnvs();});
const requestId='62000000-0000-4000-8000-000000000001',courseId='62000000-0000-4000-8000-000000000002',orgId='62000000-0000-4000-8000-000000000003';
const params={publicationId:fixture.source.publication_id,templateId:fixture.session_preparations[0].session_id,requestId,startsAt:'2099-01-15T16:30:00.000Z'};
it.each([false,true])('programación y preparación automáticas con fallo de copia=%s sin envío manual',async copyFails=>{
  vi.stubEnv('ACADEMY_HYBRID_PUBLICATION_ENABLED','true');
  const calls:string[]=[];let linked=false;
  const session={id:requestId,organization_id:orgId,course_id:courseId,video_provider:'zoom-video'};
  const rows:Record<string,unknown>={
    hybrid_publication_revisions:{...fixture.source,source_organization_id:fixture.source.organization_id,payload:fixture},
    hybrid_publication_artifacts:{course_id:courseId},hybrid_publication_decisions:{status:'APPROVED',revision:fixture.source.revision},
    courses:{id:courseId,instructor_id:fixture.course.instructor_id,is_active:true,hybrid_activated_at:'2026-12-10T20:00:00Z',hybrid_organization_id:orgId},
    live_scheduling_requests:{state:'pending',session_id:null},
  };
  const rpc=vi.fn(async(name:string,input:Record<string,unknown>)=>{
    calls.push(name);
    if(name==='reserve_hybrid_template_schedule')return {
      data:linked?{kind:'linked',sessionId:requestId}:{kind:'reserved',requestId},error:null,
    };
    expect(name).toBe('finalize_hybrid_video_session');
    expect(input).toMatchObject({p_request:requestId,p_publication:params.publicationId,p_template:params.templateId,
      p_state:{engine_preparation:fixture.session_preparations[0].template.preparation},p_assets:[`${orgId}/${requestId}/${fixture.assets[0].id}`]});
    linked=true;return {data:session,error:null};
  });
  const db={rpc,from:(table:string)=>{
    const query={select:()=>query,eq:()=>query,is:()=>query,order:()=>query,limit:()=>query,
      insert:async()=>({data:null,error:null}),upsert:async()=>({data:null,error:null}),update:()=>query,
      maybeSingle:async()=>({data:rows[table],error:null}),single:async()=>({data:rows[table],error:null}),
      then:(resolve:(result:unknown)=>unknown)=>Promise.resolve({data:table==='hybrid_publication_live_sessions'?(linked?[{template_id:params.templateId,session_id:requestId}]:[]):rows[table],error:null}).then(resolve)};return query;
  },storage:{from:()=>({copy:async()=>{calls.push('copy');return {error:copyFails?{message:'Fallo sintético'}:null};},info:async()=>({data:copyFails?null:{size:fixture.assets[0].bytes,contentType:fixture.assets[0].mime},error:null})})}};
  vi.mocked(createAdminSupabase).mockReturnValue(db as never);
  const context={db,orgId,userId:fixture.course.instructor_id,canTeach:true,isAdmin:false} as never;
  if(copyFails){await expect(scheduleHybridTemplate(context,params)).rejects.toMatchObject({status:503});expect(prepareVideoSession).not.toHaveBeenCalled();expect(rpc.mock.calls.some(([name])=>name==='finalize_hybrid_video_session')).toBe(false);return;}
  expect(await scheduleHybridTemplate(context,params)).toEqual({session});
  expect(calls).toEqual(['reserve_hybrid_template_schedule','copy','finalize_hybrid_video_session']);
  expect(prepareVideoSession).toHaveBeenCalledExactlyOnceWith(requestId);
  expect(await scheduleHybridTemplate(context,params)).toEqual({linkedSessionId:requestId});
  expect(prepareVideoSession).toHaveBeenCalledOnce();expect(calls.filter(call=>call==='copy')).toHaveLength(1);
  // La lectura del acuse no forma parte de una segunda importación.
  expect(await readPreparationDelivery(context,session,false)).toBeUndefined();
});
