import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { LiveContext } from '../server';
import { LiveError, checked } from '../errors';
import { emptyStudioState } from '../live-studio-domain';
import { studioStateSchema, type StudioState } from '../live-studio.contract';
import { repeatSessionSchema } from '../repeat-session.contract';
import { repeatSessionContent } from '../repeat-session-content';
import { STUDIO_ASSET_BUCKET, studioAssetMime } from '../studio-assets.server';
import { scheduleSession } from './schedule.service';
import { LIVE_SESSION_COLUMNS } from '../columns';

export function repeatFailure(message: string) {
  if (message.includes('LIVE_REPEAT_FORBIDDEN')) return new LiveError(403, 'Necesitas gestionar esta sesión y ser el instructor actual de su curso activo.');
  if (message.includes('LIVE_REPEAT_NOT_ENDED')) return new LiveError(409, 'Solo puedes volver a impartir una sesión finalizada.');
  if (message.includes('LIVE_REPEAT_CHANGED')) return new LiveError(409, 'La preparación cambió. Reintenta la misma solicitud para copiar su estado actual.');
  if (message.includes('LIVE_REPEAT_ASSET_INVALID')) return new LiveError(409, 'Un archivo de la preparación no está disponible. Revisa los materiales del aula original.');
  if (message.includes('LIVE_REPEAT_INVALID')) return new LiveError(400, 'Revisa la fecha futura y los datos de la sesión.');
  return new LiveError(503, 'No se pudo preparar la nueva impartición. Reintenta la misma solicitud.');
}

/** Comparación acotada también para un objeto que quedó copiado tras un timeout. */
async function assetHash(context: LiveContext, path: string) {
  const blob = checked(await context.db.storage.from(STUDIO_ASSET_BUCKET)
    .download(path, {}, { signal: AbortSignal.timeout(15_000) }));
  if (!blob || blob.size > 25 * 1024 * 1024) throw new LiveError(409, 'El archivo supera el límite del aula.');
  return createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex');
}

export async function repeatSession(context: LiveContext, sourceId: string, body: unknown) {
  if (!context.canTeach) throw new LiveError(403, 'Necesitas el rol de instructor.');
  const source = z.string().uuid().parse(sourceId).toLowerCase();
  const input = repeatSessionSchema.parse(body);
  if (source === input.request_id.toLowerCase()) throw new LiveError(400, 'La nueva impartición necesita un identificador distinto.');
  const result = await context.db.rpc('live_repeat_source', { p_org: context.orgId, p_actor: context.userId, p_source: source });
  if (result.error) throw repeatFailure(result.error.message);
  // Una respuesta perdida debe poder recuperarse incluso después del horario.
  const previous = checked(await context.db.from('live_session_repetitions').select('source_session_id')
    .eq('session_id', input.request_id).eq('organization_id', context.orgId).eq('actor_id', context.userId).maybeSingle());
  if (previous) {
    if (previous.source_session_id !== source) throw new LiveError(409, 'La solicitud corresponde a otra sesión original.');
    const session = checked(await context.db.from('live_sessions').select(LIVE_SESSION_COLUMNS)
      .eq('id', input.request_id).eq('organization_id', context.orgId).eq('instructor_id', context.userId).single());
    if (!session || Date.parse(session.starts_at) !== Date.parse(input.starts_at)) {
      throw new LiveError(409, 'La solicitud ya existe con otros datos. Consulta el historial.');
    }
    return { session };
  }
  const snapshot = z.object({
    revision: z.number().int().nonnegative(), state: studioStateSchema.nullable(),
    session: z.object({ course_id: z.string().uuid(), title: z.string(), description: z.string().nullable(),
      duration_minutes: z.number(), session_type: z.enum(['meeting','webinar']) }),
  }).parse(result.data);
  let content: StudioState;
  try { content = repeatSessionContent(snapshot.state ?? emptyStudioState(), context.orgId, source, input.request_id); }
  catch { throw new LiveError(409, 'La preparación contiene un archivo fuera del aula original.'); }
  const paths = [...new Set([...content.materials.map(item => item.asset_path),
    ...content.scenes.flatMap(item => item.asset_path ? [item.asset_path] : [])])];
  return scheduleSession(context, {
    request_id: input.request_id, course_id: snapshot.session.course_id, title: snapshot.session.title,
    description: snapshot.session.description ?? '', duration_minutes: snapshot.session.duration_minutes,
    session_type: snapshot.session.session_type, starts_at: input.starts_at,
  }, undefined, {
    sourceId: source, sourceRevision: snapshot.revision,
    async stageAssets() {
      for (const path of paths) {
        const origin = `${context.orgId}/${source}/${path.split('/')[2]}`;
        const record = checked(await context.db.from('live_studio_assets').select('path')
          .eq('path', origin).eq('session_id', source).eq('status', 'attached').maybeSingle());
        const info = checked(await context.db.storage.from(STUDIO_ASSET_BUCKET).info(origin));
        if (!record || !info || !info.size || info.size > 25 * 1024 * 1024 || !studioAssetMime.has(info.contentType ?? '') ||
          content.materials.some(item => item.asset_path === path && (item.bytes !== info.size || item.mime !== info.contentType))) {
          throw new LiveError(409, 'Un archivo de la preparación no está disponible o sus datos cambiaron.');
        }
        checked(await context.db.from('live_studio_assets').upsert({ path, status: 'staged' }, { onConflict: 'path', ignoreDuplicates: true }));
        // El destino está reservado por la solicitud idempotente; nunca sobrescribir.
        await context.db.storage.from(STUDIO_ASSET_BUCKET).copy(origin, path);
        const copied = checked(await context.db.storage.from(STUDIO_ASSET_BUCKET).info(path));
        if (!copied || copied.size !== info.size || copied.contentType !== info.contentType ||
          await assetHash(context, origin) !== await assetHash(context, path)) {
          throw new LiveError(503, 'No se confirmó la copia del archivo. Reintenta la misma solicitud.');
        }
      }
      return paths;
    },
  });
}
