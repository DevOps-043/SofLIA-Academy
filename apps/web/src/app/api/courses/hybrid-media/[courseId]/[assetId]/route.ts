import { z } from 'zod';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import { SessionService } from '@/features/auth/services/session.service';
import { handleLive, LiveError } from '@/features/live/server';
import { NextResponse } from 'next/server';

const ids = z.object({ courseId: z.string().uuid(), assetId: z.string().uuid() });

export function GET(_request: Request, { params }: { params: Promise<{ courseId: string; assetId: string }> }) {
  return handleLive(async () => {
    const user = await SessionService.getCurrentUser();
    if (!user) throw new LiveError(401, 'Inicia sesión para abrir el material');
    const { courseId, assetId } = ids.parse(await params);
    const db = createAdminSupabase();
    const { data, error } = await db.rpc('resolve_hybrid_course_media', {
      p_actor: user.id, p_course: courseId, p_asset: assetId,
    }).maybeSingle().overrideTypes<{ object_path: string }>();
    if (error) throw new LiveError(503, 'No se pudo resolver el material');
    if (!data?.object_path) throw new LiveError(404, 'Archivo no disponible');
    const signed = await db.storage.from('hybrid-publication-assets').createSignedUrl(data.object_path, 300);
    if (signed.error || !signed.data) throw new LiveError(503, 'El archivo de SofLIA aún no está disponible');
    const response = NextResponse.redirect(signed.data.signedUrl, 307);
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  });
}
