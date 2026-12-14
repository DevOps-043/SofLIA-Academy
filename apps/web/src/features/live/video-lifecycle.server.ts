import 'server-only';
import { z } from 'zod';
import { logger } from '@/lib/utils/logger';
import type { LiveContext } from './server';
import { LiveError } from './errors';

const instanceIdSchema = z.string().min(1).max(256);
export const videoLifecycleEventSchema = z.object({
  event: z.enum(['session.started', 'session.ended']),
  event_ts: z.number().int().nonnegative(),
  payload: z.object({
    account_id: z.string().min(1).max(200),
    object: z.object({
      id: instanceIdSchema.optional(),
      session_id: instanceIdSchema.optional(),
      session_name: z.string().min(1).max(200),
      session_key: z.union([z.string().uuid(), z.literal('')]).optional(),
      start_time: z.string().datetime({ offset: true }),
      end_time: z.string().datetime({ offset: true }).optional(),
    }),
  }),
}).superRefine((value, ctx) => {
  if (value.event === 'session.ended' && !value.payload.object.end_time) {
    ctx.addIssue({
      code: 'custom',
      path: ['payload', 'object', 'end_time'],
      message: 'Falta la confirmación del cierre.',
    });
  }
});

export async function applyVideoLifecycle(db: LiveContext['db'], input: unknown) {
  const parsed = videoLifecycleEventSchema.safeParse(input);
  if (!parsed.success) {
    logger.warn('El evento Video SDK no cumple el contrato.', {
      campos: parsed.error.issues.map(issue => issue.path.join('.')),
    });
    throw parsed.error;
  }

  const { event, payload: { account_id: account, object: item } } = parsed.data;
  if (account !== process.env.ZOOM_VIDEO_ACCOUNT_ID) {
    throw new LiveError(403, 'Cuenta Video SDK no autorizada.');
  }
  const instance = item.session_id ?? item.id;
  if (!instance) throw new LiveError(400, 'Falta el identificador de instancia de Video SDK.');

  let sessionId = item.session_key;
  if (!sessionId) {
    // Zoom puede omitir la clave personalizada. El nombre registrado es único.
    const { data, error } = await db.from('live_video_credentials')
      .select('session_id')
      .eq('account_id', account)
      .eq('session_name', item.session_name)
      .maybeSingle();
    if (error) throw new LiveError(503, 'No se pudo consultar el aula Video SDK.');
    if (!data) throw new LiveError(404, 'Aula Video SDK no encontrada.');
    sessionId = data.session_id;
  }

  const result = await db.rpc('live_apply_video_lifecycle', {
    p_session: sessionId,
    p_account: account,
    p_name: item.session_name,
    p_instance: instance,
    p_start: item.start_time,
    ...(event === 'session.ended' ? { p_end: item.end_time } : {}),
  });
  if (result.error) {
    if (result.error.message.includes('LIVE_VIDEO_NOT_FOUND')) {
      throw new LiveError(404, 'Aula Video SDK no encontrada.');
    }
    if (result.error.message.includes('LIVE_VIDEO_FORBIDDEN')) {
      throw new LiveError(403, 'El evento Video SDK no corresponde al aula autorizada.');
    }
    if (/LIVE_VIDEO_(INPUT|INSTANCE_CONFLICT)/.test(result.error.message)) {
      throw new LiveError(400, 'Los tiempos o la instancia Video SDK no son válidos.');
    }
    throw new LiveError(503, 'No se pudo registrar la confirmación de Video SDK.');
  }
  return result.data;
}
