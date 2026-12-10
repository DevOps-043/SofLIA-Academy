// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/[orgSlug]/instructor/courses/[courseId]/scheduling/route';
const mocks=vi.hoisted(()=>({context:vi.fn(),read:vi.fn()}));
vi.mock('../server',()=>({liveContext:mocks.context,json:(value:unknown)=>Response.json(value),
  handleLive:async(action:()=>Promise<Response>)=>{try{return await action();}catch(error){const failure=error as {status:number;message:string};return Response.json({error:failure.message},{status:failure.status});}}}));
vi.mock('../services/scheduling-guide.service',()=>({readCourseSchedulingGuide:mocks.read}));
const courseId='20000000-0000-4000-8000-000000000063';
afterEach(()=>{vi.resetAllMocks();});
it('la consulta toma la organización y el actor autenticados y no acepta autoridad del navegador',async()=>{
  const context={orgId:'org-real',userId:'actor-real'};mocks.context.mockResolvedValue(context);
  mocks.read.mockResolvedValue({kind:'standard',courseId});
  const response=await GET(new Request(`http://localhost/api/soflia/instructor/courses/${courseId}/scheduling?actor=ajeno&organization=ajena`),
    {params:Promise.resolve({orgSlug:'soflia',courseId})});
  expect(response.status).toBe(200);expect(mocks.context).toHaveBeenCalledWith('soflia');expect(mocks.read).toHaveBeenCalledWith(context,courseId);
});
it('no consulta la guía si falta identidad',async()=>{
  mocks.context.mockRejectedValue({status:401,message:'Inicia sesión'});
  const response=await GET(new Request('http://localhost'),{params:Promise.resolve({orgSlug:'soflia',courseId})});
  expect(response.status).toBe(401);expect(mocks.read).not.toHaveBeenCalled();
});
