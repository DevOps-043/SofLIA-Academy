import 'server-only';
import { z } from 'zod';
import { LiveError, type LiveContext } from './server';
import { studioRatingSchema } from './live-studio.contract';
import type { LiveSession } from './types';

export type StudioRating = z.infer<typeof studioRatingSchema>;
const ratingRowSchema = studioRatingSchema.extend({ updated_at: z.string().min(1).max(64) });
type RatingRow = z.infer<typeof ratingRowSchema>;

const FAILURES: Record<string, [number, string]> = {
  RATING_INSTRUCTOR: [403, 'El instructor de la sesión no puede calificarla.'],
  RATING_CLOSED: [409, 'La sesión fue cancelada y ya no admite calificaciones.'],
  RATING_INVALID: [400, 'La calificación debe estar entre 1 y 5 y el comentario no puede superar 1000 caracteres.'],
  LIVE_FORBIDDEN: [403, 'No tienes acceso para calificar esta sesión.'],
  LIVE_NOT_FOUND: [404, 'Sesión no encontrada.'],
};

/** Postgres devuelve `+00:00`; el contrato exige ISO con `Z`. */
function toStudioRating(row: RatingRow): StudioRating {
  return studioRatingSchema.parse({ rating: row.rating, comment: row.comment, updated_at: new Date(row.updated_at).toISOString() });
}

/** Califica la sesión como participante. El SQL vuelve a autorizar bajo bloqueo de la sesión. */
export async function rateStudioSession(
  context: LiveContext, session: LiveSession, canManage: boolean, input: { rating: number; comment?: string },
): Promise<StudioRating> {
  if (canManage || session.instructor_id === context.userId) throw new LiveError(403, FAILURES.RATING_INSTRUCTOR[1]);
  if (session.status === 'cancelled') throw new LiveError(409, FAILURES.RATING_CLOSED[1]);
  const result = await context.db.rpc('live_rate_session', {
    p_org: context.orgId, p_user: context.userId, p_session: session.id, p_rating: input.rating,
    p_comment: input.comment ?? null,
  });
  if (result.error) {
    const known = Object.keys(FAILURES).find(code => result.error!.message.includes(code));
    if (known) throw new LiveError(FAILURES[known][0], FAILURES[known][1]);
    throw new LiveError(503, 'No se pudo guardar la calificación. Vuelve a intentarlo.');
  }
  const saved = ratingRowSchema.safeParse(result.data);
  if (!saved.success) throw new LiveError(503, 'Academy devolvió una calificación incompatible.');
  return toStudioRating(saved.data);
}

/**
 * Calificación propia para el snapshot negociado. Si la migración aún no está aplicada,
 * el aula sigue funcionando sin el dato (igual que las respuestas del tutor).
 */
export async function readStudioRating(context: LiveContext, sessionId: string): Promise<StudioRating | undefined> {
  const result = await context.db.from('live_session_ratings').select('rating,comment,updated_at')
    .eq('session_id', sessionId).eq('user_id', context.userId).maybeSingle();
  const row = ratingRowSchema.safeParse(result.data);
  if (result.error || !row.success) return undefined;
  try { return toStudioRating(row.data); }
  catch { return undefined; }
}
