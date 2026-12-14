// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from '../route';
import { SessionService } from '@/features/auth/services/session.service';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
vi.mock('@/features/auth/services/session.service',()=>({SessionService:{getCurrentUser:vi.fn()}}));
vi.mock('@/lib/course-import/admin-client',()=>({createAdminSupabase:vi.fn()}));
const courseId='10000000-0000-4000-8000-000000000031',assetId='10000000-0000-4000-8000-000000000032',actor='10000000-0000-4000-8000-000000000033';
const resolve=vi.fn(),signed=vi.fn(),rpc=vi.fn();
const params={params:Promise.resolve({courseId,assetId})};
const request=new Request('https://academy.test/api/courses/hybrid-media/'+courseId+'/'+assetId);
beforeEach(()=>{
 vi.clearAllMocks();vi.mocked(SessionService.getCurrentUser).mockResolvedValue({id:actor} as never);
 resolve.mockResolvedValue({data:{object_path:'verified/qa/archivo.mp4'},error:null});
 signed.mockResolvedValue({data:{signedUrl:'https://qa.supabase.co/storage/v1/object/sign/hybrid-publication-assets/qa.mp4?token=sintetico'},error:null});
 rpc.mockReturnValue({maybeSingle:()=>({overrideTypes:resolve})});
 vi.mocked(createAdminSupabase).mockReturnValue({rpc,storage:{from:()=>({createSignedUrl:signed})}} as never);
});
it('resuelve el archivo privado con el actor autenticado y una URL breve sin caché',async()=>{
 const response=await GET(request,params);expect(response.status).toBe(307);
 expect(rpc).toHaveBeenCalledWith('resolve_hybrid_course_media',{p_actor:actor,p_course:courseId,p_asset:assetId});
 expect(signed).toHaveBeenCalledWith('verified/qa/archivo.mp4',300);
 expect(response.headers.get('cache-control')).toBe('private, no-store');expect(response.headers.get('referrer-policy')).toBe('no-referrer');
 expect(response.headers.get('location')).toContain('token=sintetico');
});
it('deniega falta de identidad antes de resolver o firmar el MP4',async()=>{
 vi.mocked(SessionService.getCurrentUser).mockResolvedValue(null);
 expect((await GET(request,params)).status).toBe(401);expect(createAdminSupabase).not.toHaveBeenCalled();expect(signed).not.toHaveBeenCalled();
});
it('no firma un archivo ajeno o no disponible',async()=>{
 resolve.mockResolvedValue({data:null,error:null});const response=await GET(request,params);
 expect(response.status).toBe(404);expect(signed).not.toHaveBeenCalled();expect(await response.text()).not.toContain('verified/');
});
it('separa la indisponibilidad del archivo sin exponer detalles de Storage',async()=>{
 signed.mockResolvedValue({data:null,error:{message:'DETALLE_INTERNO'}});const response=await GET(request,params);
 expect(response.status).toBe(503);expect(await response.text()).not.toContain('DETALLE_INTERNO');
});
