import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import type { Json } from '@/lib/supabase/types';
import { checked, liveSession, liveActorContext, LiveError, type LiveContext } from './server';
import { applyStudioCommand, emptyStudioState, projectStudioState as projectDomainState, projectPublishedDocuments, StudioDomainError, type StudioActor } from './live-studio-domain';
import { studioResponseSchema, studioStateSchema, type studioOperationSchema } from './live-studio.contract';
import type { z } from 'zod';
import { createZoomStudioJoin } from './studio-zoom.server';
import { verifyStudioAssets, studioAssetMime, STUDIO_ASSET_BUCKET } from './studio-assets.server';
import { recordingOperation } from './recordings/service.server';
import { projectStudioResponse, type StudioCapabilities } from './studio-response';
import { readStudioTutorReplies, runStudioTutor } from './studio-tutor.server';
import { readPreparationDelivery } from './preparation-delivery.server';
import { rateStudioSession, readStudioRating } from './session-rating.server';
import { markStudioAttendance } from './studio-analytics.server';

const bucket = STUDIO_ASSET_BUCKET;
function projectStudioState(...args: Parameters<typeof projectDomainState>) {
  try { return projectDomainState(...args); }
  catch (error) {
    if (error instanceof StudioDomainError) throw new LiveError(403, error.message);
    throw error;
  }
}
async function revalidateStudioAccess(context: LiveContext, sessionId: string) {
  const fresh = await liveActorContext(context.userId, context.orgId);
  const organization = checked(await fresh.db.from('organizations').select('is_active').eq('id', context.orgId).maybeSingle());
  if (!organization?.is_active) throw new LiveError(403, 'Organización sin acceso');
  return liveSession(fresh, sessionId);
}

export async function executeStudio(
  context: LiveContext,
  sessionId: string,
  operation: z.infer<typeof studioOperationSchema>,
  capabilities: StudioCapabilities = {},
) {
  const { participation, documents, rooms, tutor } = capabilities;
  if (!participation && operation.type === 'command' && ['reaction', 'chat_interval'].includes(operation.command.type)) {
    throw new LiveError(409, 'Actualiza Hub para usar los controles de participación.');
  }
  if (operation.type === 'recordings') {
    if ('dashboard' in operation.operation && operation.operation.dashboard)
      throw new LiveError(403, 'Gestiona las grabaciones del dashboard desde Academy.');
    return recordingOperation(context, sessionId, operation.operation);
  }
  const { session, canManage } = await liveSession(context, sessionId);
  const user = checked(await context.db.from('users').select('display_name,first_name').eq('id', context.userId).single());
  const actor: StudioActor = { id: context.userId, name: (user?.display_name || user?.first_name || 'Participante').slice(0, 160), canManage, courseId: session.course_id, status: session.status };
  const row = checked(await context.db.from('live_studio_state').select('state').eq('session_id', sessionId).maybeSingle());
  const state = row ? studioStateSchema.parse(row.state) : emptyStudioState();
  projectStudioState(state, actor, new Date().toISOString());
  if (operation.type === 'rate') {
    const { type, ...input } = operation;
    void type;
    return studioResponseSchema.parse({ rating: await rateStudioSession(context, session, canManage, input) });
  }
  if (operation.type === 'zoom') {
    const zoom = await createZoomStudioJoin(context, session, actor, operation.recording_notice_version);
    const finalAccess = await revalidateStudioAccess(context, sessionId);
    const latest = checked(await context.db.from('live_studio_state').select('state').eq('session_id', sessionId).maybeSingle());
    if (finalAccess.canManage !== canManage || ['ended', 'cancelled'].includes(finalAccess.session.status)) throw new LiveError(403, 'Los permisos de la sesión cambiaron');
    projectStudioState(latest ? studioStateSchema.parse(latest.state) : emptyStudioState(), actor, new Date().toISOString());
    return { zoom };
  }
  if (operation.type === 'upload') {
    if (!canManage || ['ended','cancelled'].includes(session.status)) throw new LiveError(403, 'No puedes publicar material en esta sesión');
    if (!studioAssetMime.has(operation.mime)) throw new LiveError(400, 'Formato de archivo no permitido');
    const path = `${context.orgId}/${sessionId}/${randomUUID()}`;
    const upload = checked(await context.db.storage.from(bucket).createSignedUploadUrl(path, { upsert: false }));
    if (!upload) throw new LiveError(503, 'No se pudo preparar la subida');
    checked(await context.db.from('live_studio_assets').insert({ path, session_id: sessionId, status: 'staged' }));
    const finalAccess = await revalidateStudioAccess(context, sessionId);
    if (!finalAccess.canManage || ['ended', 'cancelled'].includes(finalAccess.session.status)) throw new LiveError(403, 'Los permisos de la sesión cambiaron');
    return { upload: { path, token: upload.token, url: upload.signedUrl } };
  }
  if (operation.type === 'soflia_public' || operation.type === 'soflia_private') {
    if (!tutor) throw new LiveError(400, 'Actualiza el cliente para consultar a SofLIA.');
    const tutor_answer = await runStudioTutor(context, session, state, actor, operation);
    if (operation.type === 'soflia_private') return studioResponseSchema.parse({ tutor_answer });
  }
  let next = state;
  if (operation.type === 'command') {
    const hash = createHash('sha256').update(JSON.stringify(operation.command)).digest('hex');
    if (operation.command.type === 'import_engine' && state.engine_revision === operation.command.manifest.revision &&
      state.engine_payload_hash && state.engine_payload_hash !== hash) {
      throw new LiveError(409, 'La revisión de preparación ya fue recibida con otro contenido.');
    }
    const alreadyDelivered = operation.command.type === 'import_engine' &&
      state.engine_revision === operation.command.manifest.revision && state.engine_payload_hash === hash;
    const duplicate = checked(await context.db.from('live_studio_commands').select('payload_hash').eq('session_id', sessionId).eq('user_id', context.userId).eq('id', operation.id).maybeSingle());
    if (duplicate && duplicate.payload_hash !== hash) throw new LiveError(409, 'El identificador de operación ya fue utilizado');
    if (!duplicate && !alreadyDelivered) {
      // SQL fusiona presencia sobre el estado vigente bajo bloqueo, sin perder otros actores.
      if (operation.command.type !== 'presence' && operation.revision !== state.revision) throw new LiveError(409, 'El estado cambió. Actualiza antes de repetir la acción');
      try { next = applyStudioCommand(state, operation.command, actor, operation.id, new Date().toISOString(), randomUUID); }
      catch (error) {
        if (error instanceof StudioDomainError) throw new LiveError(error.code === 'forbidden' ? 403 : error.code === 'closed' ? 409 : error.code === 'rate_limited' ? 429 : 400, error.message);
        throw error;
      }
      if (operation.command.type === 'import_engine') next.engine_payload_hash = hash;
      await verifyStudioAssets(context, sessionId, state, next);
      const committed = await context.db.rpc('live_studio_commit', { p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_id: operation.id, p_hash: hash, p_expected: operation.revision, p_type: operation.command.type, p_state: next as unknown as Json });
      if (committed.error) {
        if(committed.error.message.includes('STUDIO_SLOW_MODE'))throw new LiveError(429,'Espera el intervalo configurado antes de volver a enviar.');
        if(committed.error.message.includes('STUDIO_REACTION_RATE'))throw new LiveError(429,'Espera un segundo antes de volver a reaccionar.');
        if (committed.error.message.includes('STUDIO_RATE_LIMITED')) throw new LiveError(429, 'Espera antes de volver a enviar.');
        if (/STUDIO_(CONFLICT|ID_CONFLICT)/.test(committed.error.message)) throw new LiveError(409, 'El estado cambió. Actualiza antes de repetir la acción');
        if (committed.error.message.includes('LIVE_FORBIDDEN')) throw new LiveError(403, 'El acceso a la sesión cambió');
        if (committed.error.message.includes('STUDIO_INVALID_ASSET')) throw new LiveError(409, 'El archivo caducó. Vuelve a subirlo antes de publicar');
        throw new LiveError(503, 'No se pudo guardar el estado de la sesión');
      }
    }
  }
  if (operation.type === 'command' || operation.type === 'soflia_public') {
    const latest = checked(await context.db.from('live_studio_state').select('state').eq('session_id', sessionId).maybeSingle());
    next = latest ? studioStateSchema.parse(latest.state) : emptyStudioState();
  }
  // Asistencia para métricas: solo participantes; nunca bloquea la presencia.
  if (operation.type === 'command' && operation.command.type === 'presence' && !canManage) await markStudioAttendance(context, sessionId, next);
  const now = new Date().toISOString();
  const visible = projectStudioState(next, actor, now, rooms);
  const paths = [...new Set([...visible.materials.map((item) => item.asset_path), ...visible.scenes.flatMap((scene) => scene.asset_path ? [scene.asset_path] : [])])];
  const asset_urls: Record<string, string> = {};
  if (paths.length) {
    const urls = checked(await context.db.storage.from(bucket).createSignedUrls(paths, 900));
    for (const item of urls || []) if (item.path && item.signedUrl && !item.error) asset_urls[item.path] = item.signedUrl;
  }
  const tutor_replies = tutor ? await readStudioTutorReplies(context, sessionId, visible.messages) : undefined;
  const my_rating = capabilities.rating && !canManage ? await readStudioRating(context, sessionId) : undefined;
  // Revalidar membresía tras llamadas al proveedor antes de entregar contenido.
  const preparation_delivery = capabilities.preparationReceipt && canManage
    ? await readPreparationDelivery(context, session, canManage, next) : undefined;
  const finalAccess = await revalidateStudioAccess(context, sessionId);
  if (finalAccess.canManage !== canManage) throw new LiveError(403, 'Los permisos de la sesión cambiaron');
  // Una publicación o un bloqueo puede cambiar durante la firma de URLs.
  const finalRow = checked(await context.db.from('live_studio_state').select('state').eq('session_id', sessionId).maybeSingle());
  const finalState = finalRow ? studioStateSchema.parse(finalRow.state) : emptyStudioState();
  projectStudioState(finalState, actor, now, rooms);
  if (finalState.revision !== next.revision) throw new LiveError(409, 'El estado cambió. Actualiza antes de repetir la acción');
  const published_documents = documents ? projectPublishedDocuments(next) : undefined;
  const response = studioResponseSchema.parse({
    snapshot: {
      session_id: sessionId, user_id: actor.id, can_manage: actor.canManage, title: session.title,
      ...(preparation_delivery ? { preparation_delivery } : {}),
      session_status: finalAccess.session.status, server_time: now, state: visible, asset_urls, tutor_replies, published_documents,
      ...(my_rating ? { my_rating } : {}),
    },
  });
  return projectStudioResponse(response, capabilities);
}
