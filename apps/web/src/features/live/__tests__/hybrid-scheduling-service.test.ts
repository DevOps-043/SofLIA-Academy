// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { readHybridPublication, scheduleHybridTemplate } from '../hybrid-publications.server';
import { readCourseSchedulingGuide } from '../services/scheduling-guide.service';
import { scheduleSession } from '../services/schedule.service';
import fixture from '@/lib/course-import/contracts/fixtures/hybrid-package-v2.json';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import type { LiveContext } from '../server';
vi.mock('@/lib/course-import/admin-client',()=>({createAdminSupabase:vi.fn()}));
vi.mock('../services/schedule.service',()=>({scheduleSession:vi.fn()}));
const courseId='20000000-0000-4000-8000-000000000081';
const requestId='20000000-0000-4000-8000-000000000082';
const linkedId='20000000-0000-4000-8000-000000000083';
const params={publicationId:fixture.source.publication_id,templateId:fixture.session_preparations[0].session_id,requestId,startsAt:'2099-01-15T16:30:00.000Z'};
afterEach(()=>{vi.resetAllMocks();vi.unstubAllEnvs();});
function setup(kind:'reserved'|'linked'|'conflict'|'historical'='reserved') {
  vi.stubEnv('ACADEMY_HYBRID_PUBLICATION_ENABLED','true');
  const calls:string[]=[];
  function query(data:unknown) {
    const result={data,error:null};
    const builder={select:()=>builder,eq:()=>builder,in:()=>builder,order:()=>builder,limit:()=>builder,
      maybeSingle:async()=>result,single:async()=>result,then:(accept:(value:typeof result)=>unknown)=>Promise.resolve(result).then(accept)};
    return builder;
  }
  const db={from:vi.fn((table:string)=>query(table==='hybrid_publication_revisions'?{...fixture.source,source_organization_id:fixture.source.organization_id,payload:fixture}
    :table==='hybrid_publication_artifacts'?{course_id:courseId}:table==='hybrid_publication_decisions'?{status:'APPROVED',revision:fixture.source.revision}
    :table==='courses'?{id:courseId,instructor_id:fixture.course.instructor_id,is_active:true,hybrid_activated_at:'2026-12-10T12:00:00Z'}
    :table==='live_sessions'?[{id:linkedId,starts_at:'2026-12-10T16:30:00Z',duration_minutes:90}]
    :table==='hybrid_publication_live_sessions'&&kind==='historical'?[{template_id:params.templateId,session_id:linkedId}]:[])),
    rpc:vi.fn(async()=>{calls.push('reserve');return {data:kind==='linked'?{kind:'linked',sessionId:requestId}:{kind:'reserved',requestId},
      error:kind==='conflict'?{message:'HYBRID_SCHEDULING_RESERVED'}:null};})};
  vi.mocked(createAdminSupabase).mockReturnValue(db as never);
  vi.mocked(scheduleSession).mockImplementation(async()=>{calls.push('schedule');return {session:{id:requestId} as never};});
  const context={db,canTeach:true,isAdmin:false,userId:fixture.course.instructor_id,orgId:'20000000-0000-4000-8000-000000000001'} as unknown as LiveContext;
  return {db,context,calls};
}

it('reserva la plantilla antes de llamar al programador existente y conserva requestId y preparación',async()=>{
  const {context,calls}=setup();
  expect(await scheduleHybridTemplate(context,params)).toMatchObject({session:{id:requestId}});
  expect(calls).toEqual(['reserve','schedule']);
  expect(scheduleSession).toHaveBeenCalledWith(context,expect.objectContaining({request_id:requestId,starts_at:params.startsAt}),
    expect.objectContaining({publicationId:params.publicationId,templateId:params.templateId,state:expect.objectContaining({engine_revision:`hybrid:${params.publicationId}:${params.templateId}`})}));
});
it('solo ofrece gestión docente al instructor asignado aunque un administrador pueda revisar', async () => {
  const {context}=setup();
  expect(await readHybridPublication(context,params.publicationId)).toMatchObject({canManageCourse:true,canReview:false});
  expect(await readHybridPublication({...context,isAdmin:true},params.publicationId)).toMatchObject({canManageCourse:true,canReview:true});
  expect(await readHybridPublication({...context,isAdmin:true,userId:linkedId},params.publicationId)).toMatchObject({canManageCourse:false,canReview:true,canSchedule:false});
  await expect(readHybridPublication({...context,userId:linkedId},params.publicationId)).rejects.toMatchObject({status:404});
});
it('una edición histórica no impide reservar la nueva edición de una plantilla',async()=>{
  const {context,calls}=setup('historical');
  expect(await scheduleHybridTemplate(context,params)).toMatchObject({session:{id:requestId}});
  expect(calls).toEqual(['reserve','schedule']);
});
it('recupera la edición de la misma solicitud sin copiar archivos ni crear un aula',async()=>{
  const {context,calls}=setup('linked');
  expect(await scheduleHybridTemplate(context,params)).toEqual({linkedSessionId:requestId});
  expect(scheduleSession).not.toHaveBeenCalled();
  expect(calls).toEqual(['reserve']);
});
it('un conflicto de reserva no copia archivos ni llama al programador',async()=>{
  const {context,db}=setup('conflict');
  await expect(scheduleHybridTemplate(context,params)).rejects.toMatchObject({status:409});
  expect(scheduleSession).not.toHaveBeenCalled();expect(db.from.mock.calls.some(([table])=>table==='live_studio_assets')).toBe(false);
});
it('la guía usa actor/organización del contexto y rechaza respuestas ajenas, errores y actores no habilitados',async()=>{
  const {context,db}=setup();
  db.rpc.mockResolvedValue({data:{kind:'standard',courseId} as never,error:null});
  expect(await readCourseSchedulingGuide(context,courseId)).toEqual({kind:'standard',courseId});
  expect(db.rpc).toHaveBeenCalledWith('live_course_scheduling_guide',{p_org:context.orgId,p_actor:context.userId,p_course:courseId});
  db.rpc.mockResolvedValue({data:{kind:'standard',courseId:requestId} as never,error:null});
  await expect(readCourseSchedulingGuide(context,courseId)).rejects.toMatchObject({status:503});
  db.rpc.mockResolvedValue({data:null as never,error:{message:'HYBRID_SCHEDULING_FORBIDDEN'}});
  await expect(readCourseSchedulingGuide(context,courseId)).rejects.toMatchObject({status:404});
  db.rpc.mockClear();
  await expect(readCourseSchedulingGuide({...context,canTeach:false},courseId)).rejects.toMatchObject({status:403});
  expect(db.rpc).not.toHaveBeenCalled();
});
