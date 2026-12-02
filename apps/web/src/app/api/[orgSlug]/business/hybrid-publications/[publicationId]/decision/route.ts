import { z } from 'zod';
import { handleLive, json, liveContext, LiveError } from '@/features/live/server';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import { hybridWorkspaceEnabled } from '@/features/live/hybrid-publication-config';

const decisionSchema = z.object({ decision: z.enum(['APPROVED', 'REJECTED']) }).strict();
const resultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('APPROVED'), course_id: z.string().uuid() }).strict(),
  z.object({ status: z.literal('REJECTED'), course_id: z.null() }).strict(),
]);
const conflicts = new Set([
  'HYBRID_PUBLICATION_DECISION_CONFLICT',
  'HYBRID_PUBLICATION_STALE',
  'HYBRID_PUBLICATION_SLUG_CONFLICT',
  'HYBRID_PUBLICATION_COURSE_UNAVAILABLE',
  'HYBRID_PUBLICATION_ACTIVITY_TYPE_CONFLICT',
]);

type Context = { params: Promise<{ orgSlug: string; publicationId: string }> };

export function POST(request: Request, { params }: Context) {
  return handleLive(async () => {
    if (!hybridWorkspaceEnabled()) throw new LiveError(404, 'Talleres híbridos aún no disponibles');
    const { orgSlug, publicationId } = await params;
    const { isAdmin, userId, orgId } = await liveContext(orgSlug);
    if (!isAdmin) throw new LiveError(403, 'Se requiere administrar esta organización');

    const publication = z.string().uuid().parse(publicationId);
    if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
      throw new LiveError(415, 'Envía la decisión como JSON');
    }
    const input = decisionSchema.safeParse(await request.json());
    if (!input.success) throw input.error;
    const db = createAdminSupabase();
    const { data, error } = await db.rpc('decide_hybrid_publication', {
      p_actor: userId,
      p_organization: orgId,
      p_publication: publication,
      p_decision: input.data.decision,
    });

    if (error?.message === 'HYBRID_PUBLICATION_FORBIDDEN') {
      throw new LiveError(403, 'Publicación fuera de la organización o sin acceso');
    }
    if (error?.message === 'HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN') {
      throw new LiveError(409, 'El instructor debe tener acceso activo para impartir en esta organización');
    }
    if (error && conflicts.has(error.message)) throw new LiveError(409, error.message);
    const result = resultSchema.safeParse(data);
    if (error || !result.success) throw new LiveError(503, 'No se pudo registrar la decisión de publicación híbrida');
    return json(result.data);
  });
}
