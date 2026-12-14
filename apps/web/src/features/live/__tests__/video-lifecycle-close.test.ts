// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { changeSessionStatus } from '../services/lifecycle.service';
import type { LiveContext } from '../server';
import type { LiveSession } from '../types';
const mocked=vi.hoisted(()=>({end:vi.fn(),queue:vi.fn()}));
vi.mock('../video-sdk.server',()=>({endVideoSession:mocked.end}));
vi.mock('../recordings/events.server',()=>({queueEndedRecordings:mocked.queue}));
const session={id:'51000000-0000-4000-8000-000000000009',organization_id:'qa',instructor_id:'docente',status:'live',video_provider:'zoom-video'} as LiveSession;
beforeEach(()=>vi.resetAllMocks());
function context(status:string){
  const maybeSingle=vi.fn().mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{...session,status},error:null});
  const query={update:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle};
  const db={from:vi.fn(()=>query)};return {ctx:{db,orgId:'qa'} as unknown as LiveContext,query};
}
it('reconoce el cierre ya confirmado por webhook sin devolver un conflicto falso',async()=>{
  const {ctx,query}=context('ended');
  expect(await changeSessionStatus(ctx,session,{status:'ended'})).toMatchObject({session:{id:session.id,status:'ended'}});
  expect(mocked.end).toHaveBeenCalledOnce();expect(mocked.queue).toHaveBeenCalledOnce();
  expect(query.eq).toHaveBeenCalledWith('organization_id','qa');
});
it('no convierte un estado competidor diferente en un cierre exitoso',async()=>{
  const {ctx}=context('cancelled');await expect(changeSessionStatus(ctx,session,{status:'ended'})).rejects.toMatchObject({status:409});
  expect(mocked.queue).not.toHaveBeenCalled();
});
it('un fallo al cerrar el proveedor no escribe un cierre académico inventado',async()=>{
  const {ctx,query}=context('ended');mocked.end.mockRejectedValueOnce(new Error('Proveedor no disponible'));
  await expect(changeSessionStatus(ctx,session,{status:'ended'})).rejects.toThrow('Proveedor no disponible');
  expect(query.update).not.toHaveBeenCalled();
});
