// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import { readPreparationDelivery } from '../preparation-delivery.server';
import { emptyStudioState } from '../live-studio-domain';
vi.mock('@/lib/course-import/admin-client',()=>({createAdminSupabase:vi.fn()}));
afterEach(()=>vi.clearAllMocks());
const session={id:'00000000-0000-4000-8000-000000000031',organization_id:'org-qa'};
const context={orgId:session.organization_id} as never;
it('no consulta datos privilegiados para participante o tenant ajeno', async()=>{
  expect(await readPreparationDelivery(context,session,false)).toBeUndefined();
  await expect(readPreparationDelivery(context,{...session,organization_id:'otra'},true)).rejects.toMatchObject({status:403});
  expect(createAdminSupabase).not.toHaveBeenCalled();
});
it.each(['error','throw','none','missing'] as const)('representa %s sin fingir una entrega ni escribir',async kind=>{
  const terminal=vi.fn(async()=>({data:kind==='none'?null:{publication_id:'publicacion',template_id:'plantilla'},error:kind==='error'?{message:'detalle privado'}:null}));
  const query={select:()=>query,eq:()=>query,maybeSingle:terminal};
  vi.mocked(createAdminSupabase).mockImplementation(()=>{if(kind==='throw')throw Error('Sin configuración');return {from:()=>query} as never;});
  const result=await readPreparationDelivery(context,session,true,emptyStudioState());
  if(kind==='none')expect(result).toBeUndefined();
  else expect(result).toMatchObject({status:kind==='missing'?'missing':'unavailable',prepared_at:null});
  expect(JSON.stringify(result) ?? '').not.toContain('detalle privado');
});
