import 'server-only';
import { createHash } from 'node:crypto';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import { hybridPublicationPackageSchema } from '@/lib/course-import/contracts/hybrid-publication-package';
import type { HybridPublicationAsset } from '@/lib/course-import/contracts/hybrid-publication-preparation';
import { engineSessionManifestSchema } from './engine-preparation.contract';
import { applyStudioCommand, emptyStudioState } from './live-studio-domain';
import { checked, LiveError } from './errors';
import type { LiveContext } from './server';
import { scheduleSession } from './services/schedule.service';
import { LIVE_SESSION_TITLE_MAX_LENGTH, scheduleSchema } from './schemas';
import { STUDIO_ASSET_BUCKET, studioAssetMime } from './studio-assets.server';
import { hybridWorkspaceEnabled } from './hybrid-publication-config';
import { z } from 'zod';
import { schedulingFailure } from './services/scheduling-guide.service';

const privateBucket = 'hybrid-publication-assets';
function requireWorkspace(context: LiveContext) {
  if (!hybridWorkspaceEnabled()) throw new LiveError(404, 'Talleres híbridos aún no disponibles');
  if (!context.canTeach) throw new LiveError(403, 'Se requiere acceso de instructor o administrador');
}

export async function listHybridPublications(context: LiveContext) {
  requireWorkspace(context);
  const db = createAdminSupabase();
  const rows = checked(await db.rpc('list_hybrid_publication_reviews', {
    p_org: context.orgId, p_actor: context.userId,
  }));
  return { publications: rows ?? [], canReview: context.isAdmin };
}

export async function readHybridPublication(context: LiveContext, publicationId: string) {
  requireWorkspace(context);
  const db = createAdminSupabase();
  const revision = checked(await db.from('hybrid_publication_revisions')
    .select('revision,source_organization_id,artifact_id')
    .eq('publication_id', publicationId).maybeSingle());
  if (!revision) throw new LiveError(404, 'Publicación fuera de la organización o sin acceso');
  const artifact = checked(await db.from('hybrid_publication_artifacts').select('course_id')
    .eq('source_organization_id', revision.source_organization_id)
    .eq('artifact_id', revision.artifact_id).eq('organization_id', context.orgId).maybeSingle());
  if (!artifact) throw new LiveError(404, 'Publicación fuera de la organización o sin acceso');
  const decision = checked(await db.from('hybrid_publication_decisions').select('status')
    .eq('source_organization_id', revision.source_organization_id).eq('artifact_id', revision.artifact_id)
    .eq('revision', revision.revision).maybeSingle());
  const status = decision?.status ?? 'RECEIVED';
  const course = artifact.course_id ? checked(await db.from('courses').select('id,instructor_id,is_active,hybrid_activated_at')
    .eq('id', artifact.course_id).eq('hybrid_organization_id', context.orgId).maybeSingle()) : null;
  if (!context.isAdmin && (status !== 'APPROVED' || course?.instructor_id !== context.userId)) {
    throw new LiveError(404, 'Publicación fuera de la organización o sin acceso');
  }
  const sessions = status === 'APPROVED' ? checked(await db.from('hybrid_publication_live_sessions')
    .select('template_id,session_id').eq('source_organization_id', revision.source_organization_id)
    .eq('artifact_id', revision.artifact_id)) : [];
  const approved = status === 'APPROVED' ? checked(await db.from('hybrid_publication_decisions').select('revision')
    .eq('source_organization_id', revision.source_organization_id).eq('artifact_id', revision.artifact_id)
    .eq('status', 'APPROVED').order('revision', { ascending: false }).limit(1).maybeSingle()) : null;
  const current = approved?.revision === revision.revision;
  const payload = checked(await db.from('hybrid_publication_revisions').select('payload')
    .eq('publication_id', publicationId).single());
  return {
    publication: hybridPublicationPackageSchema.parse(payload?.payload),
    status, sessions: sessions ?? [], canReview: context.isAdmin,
    canSchedule: current && course?.instructor_id === context.userId && course.is_active === true && Boolean(course.hybrid_activated_at),
    canActivate: current && context.isAdmin && course?.hybrid_activated_at === null,
    courseId: course?.id ?? null,
  };
}

export async function activateHybridPublication(context: LiveContext, publicationId: string) {
  requireWorkspace(context);
  if (!context.isAdmin) throw new LiveError(403, 'Solo un administrador puede activar el taller');
  const db = createAdminSupabase();
  const { data, error } = await db.rpc('activate_hybrid_publication', {
    p_actor: context.userId, p_org: context.orgId, p_publication: publicationId,
  });
  if (error?.message === 'HYBRID_PUBLICATION_FORBIDDEN') throw new LiveError(403, 'La publicación pertenece a otra organización');
  if (error?.message === 'HYBRID_PUBLICATION_NOT_APPROVED' || error?.message === 'HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN') {
    throw new LiveError(409, 'La publicación vigente y su instructor deben seguir aprobados');
  }
  if (error || typeof data !== 'string') throw new LiveError(503, 'No se pudo activar el taller híbrido');
  return { courseId: data };
}

async function copyStudioAsset(context: LiveContext, requestId: string, source: string, asset: HybridPublicationAsset) {
  if (!studioAssetMime.has(asset.mime)) throw new LiveError(409, 'El formato del adjunto no es compatible con el aula');
  const path = `${context.orgId}/${requestId}/${asset.id}`;
  const db = createAdminSupabase();
  checked(await db.from('live_studio_assets').upsert({ path, status: 'staged' }, { onConflict: 'path', ignoreDuplicates: true }));
  const { error } = await db.storage.from(privateBucket).copy(source, path, { destinationBucket: STUDIO_ASSET_BUCKET });
  // Si la respuesta se perdió, el objeto puede estar disponible con el mismo nombre.
  const info = checked(await db.storage.from(STUDIO_ASSET_BUCKET).info(path));
  if (!info || info.size !== asset.bytes || info.contentType !== asset.mime) {
    throw new LiveError(503, error ? 'No se pudo copiar el archivo al aula' : 'El archivo copiado no coincide con la plantilla');
  }
  if (error) {
    const stream = checked(await db.storage.from(STUDIO_ASSET_BUCKET)
      .download(path, {}, { signal: AbortSignal.timeout(15_000) }).asStream());
    if (!stream) throw new LiveError(503, 'No se pudo verificar el archivo copiado');
    const reader = stream.getReader();
    const hash = createHash('sha256');
    let bytes = 0;
    try {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        bytes += chunk.value.byteLength;
        if (bytes > asset.bytes) throw new LiveError(503, 'El archivo copiado no coincide con la plantilla');
        hash.update(chunk.value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (bytes !== asset.bytes || hash.digest('hex') !== asset.sha256) {
      throw new LiveError(503, 'El archivo copiado no coincide con la plantilla');
    }
  }
  return path;
}

export async function scheduleHybridTemplate(context: LiveContext, params: {
  publicationId: string; templateId: string; requestId: string; startsAt: string; title?: string;
}) {
  const review = await readHybridPublication(context, params.publicationId);
  const pending = review.sessions.find(row => row.template_id === params.templateId);
  if (pending) return { linkedSessionId: pending.session_id };
  if (!review.canSchedule || !review.courseId) throw new LiveError(409, 'Se requiere un curso híbrido activo de tu autoría');
  const { publication } = review;
  const selected = publication.session_preparations.find(entry => entry.session_id === params.templateId);
  const session = publication.delivery.sessions.find(entry => entry.session_id === params.templateId);
  if (!selected || !session) throw new LiveError(404, 'Plantilla aprobada no encontrada');
  const title = scheduleSchema.shape.title.safeParse(
    session.title.length > LIVE_SESSION_TITLE_MAX_LENGTH ? params.title : session.title,
  );
  if (!title.success) {
    throw new LiveError(409, `Escribe un título de hasta ${LIVE_SESSION_TITLE_MAX_LENGTH} caracteres para programar el aula.`);
  }
  const input = scheduleSchema.parse({
    request_id: params.requestId, course_id: review.courseId, title: title.data, starts_at: params.startsAt,
    duration_minutes: session.minutes, session_type: 'meeting',
  });
  const reservation = await context.db.rpc('reserve_hybrid_template_schedule', {
    p_org: context.orgId, p_actor: context.userId, p_publication: params.publicationId,
    p_template: params.templateId, p_request: params.requestId, p_starts: params.startsAt,
  });
  if (reservation.error) throw schedulingFailure(reservation.error);
  const claim = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('linked'), sessionId: z.string().uuid() }),
    z.object({ kind: z.literal('reserved'), requestId: z.literal(params.requestId) }),
  ]).safeParse(reservation.data);
  if (!claim.success) throw new LiveError(503, 'No se pudo confirmar la reserva de la plantilla.');
  if (claim.data.kind === 'linked') return { linkedSessionId: claim.data.sessionId };
  const { template } = selected;
  const assetIds = new Set([
    ...template.materials.map(item => item.asset_id),
    ...template.scenes.flatMap(item => item.asset_id ? [item.asset_id] : []),
  ]);
  const assets = new Map(publication.assets.filter(asset => assetIds.has(asset.id)).map(asset => [asset.id, asset]));
  const path = (id: string) => `${context.orgId}/${params.requestId}/${id}`;
  const manifest = engineSessionManifestSchema.parse({
    ...template,
    version: 1, course_id: review.courseId,
    revision: `hybrid:${params.publicationId}:${params.templateId}`,
    materials: template.materials.map(({ asset_id, ...material }) => ({
      ...material, asset_path: path(asset_id), mime: assets.get(asset_id)?.mime, bytes: assets.get(asset_id)?.bytes,
    })),
    scenes: template.scenes.map(({ asset_id, ...scene }) => ({ ...scene, ...(asset_id ? { asset_path: path(asset_id) } : {}) })),
  });
  const state = applyStudioCommand(emptyStudioState(), { type: 'import_engine', manifest }, {
    id: context.userId, name: 'Instructor', canManage: true, courseId: review.courseId, status: 'scheduled',
  }, params.requestId, new Date().toISOString(), () => params.requestId);
  return scheduleSession(context, input, {
    publicationId: params.publicationId, templateId: params.templateId, state,
    async stageAssets() {
      const paths = [];
      const source = publication.source;
      for (const asset of assets.values()) {
        const origin = `verified/${source.organization_id}/${source.artifact_id}/${source.publication_id}/${asset.id}/${asset.sha256}`;
        paths.push(await copyStudioAsset(context, params.requestId, origin, asset));
      }
      return paths;
    },
  });
}
