import 'server-only';
import { createHash } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { dialogueActivityConfigSchema } from '@/features/courses/types/dialogue-runtime/dialogue-activity-config.schema';
import { scanUploadForMalware } from '@/lib/upload/antimalware.server';
import { HYBRID_ASSET_MAX_BYTES, type HybridPublicationAsset } from './contracts/hybrid-publication-preparation';
import { createAdminSupabase } from './admin-client';
import { HybridPublicationError, type HybridPublicationOperation } from './hybrid-publication-transport.server';
import { hybridWorkspaceEnabled } from '@/features/live/hybrid-publication-config';

const BUCKET = 'hybrid-publication-assets';
type Admin = ReturnType<typeof createAdminSupabase>;
type FileOperation = Extract<HybridPublicationOperation, { type: 'reserve_asset' | 'confirm_asset' }>;
type AssetStorage = ReturnType<Admin['storage']['from']>;

const CONFLICTS = new Set([
  'HYBRID_PUBLICATION_REVISION_CONFLICT', 'HYBRID_PUBLICATION_ID_CONFLICT',
  'HYBRID_PUBLICATION_STALE', 'HYBRID_PUBLICATION_ASSET_CONFLICT',
  'HYBRID_PUBLICATION_ASSET_NOT_RESERVED', 'HYBRID_PUBLICATION_ASSETS_PENDING',
]);

function databaseError(error: { message: string }): never {
  if (CONFLICTS.has(error.message)) throw new HybridPublicationError(error.message, 409);
  if (error.message === 'HYBRID_PUBLICATION_FORBIDDEN') throw new HybridPublicationError(error.message, 403);
  if (error.message === 'HYBRID_PUBLICATION_NOT_FOUND') throw new HybridPublicationError(error.message, 404);
  if (error.message === 'HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN') throw new HybridPublicationError(error.message, 409);
  if (error.message === 'HYBRID_PUBLICATION_ASSET_QUOTA') throw new HybridPublicationError(error.message, 413);
  if (error.message === 'HYBRID_PUBLICATION_INVALID') throw new HybridPublicationError(error.message, 400);
  throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
}

async function stage(db: Admin, operation: FileOperation, phase: 'reserve' | 'inspect' | 'confirm') {
  const { source, asset } = operation;
  const { data, error } = await db.rpc('stage_hybrid_publication_asset', {
    p_operation: phase,
    p_actor: operation.actor_id,
    p_source_organization: source.organization_id,
    p_source_slug: source.organization_slug,
    p_artifact: source.artifact_id,
    p_publication: source.publication_id,
    p_asset: asset.id,
    p_mime: asset.mime,
    p_bytes: asset.bytes,
    p_sha256: asset.sha256,
  });
  if (error) databaseError(error);
  if (data !== 'RESERVED' && data !== 'VERIFIED') {
    throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
  }
  return data;
}

async function checkedBytes(storage: AssetStorage, path: string, asset: HybridPublicationAsset) {
  const { data: stream, error } = await storage.download(
    path, {}, { cache: 'no-store', signal: AbortSignal.timeout(15_000) },
  ).asStream();
  if (error?.status === 404) throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_NOT_UPLOADED', 409);
  if (error || !stream) throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
  const bytes = Buffer.alloc(asset.bytes);
  const reader = stream.getReader();
  let offset = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      if (part.value.byteLength > bytes.length - offset) {
        await reader.cancel().catch(() => undefined);
        throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_MISMATCH', 422);
      }
      bytes.set(part.value, offset);
      offset += part.value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== bytes.length || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) {
    throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_MISMATCH', 422);
  }
  return bytes;
}

async function verifyAsset(bytes: Buffer, asset: HybridPublicationAsset) {
  const detected = await fileTypeFromBuffer(bytes).catch(() => undefined);
  if (detected?.mime !== asset.mime) throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_MISMATCH', 422);
  if (asset.mime.startsWith('application/')) {
    const file = new File([new Uint8Array(bytes)], `${asset.id}.${detected.ext}`, { type: asset.mime });
    const result = await scanUploadForMalware(file, { bucket: BUCKET, detectedMime: asset.mime });
    if (result.status === 'infected') throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_REJECTED', 422);
    if (result.status !== 'clean') throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_SCAN_UNAVAILABLE', 503);
  }
}

async function verifyLargeVideo(storage: AssetStorage, path: string, asset: HybridPublicationAsset) {
  const { data: stream, error } = await storage.download(
    path, {}, { cache: 'no-store', signal: AbortSignal.timeout(45_000) },
  ).asStream();
  if (error?.status === 404 || error?.statusCode === '404') {
    throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_NOT_UPLOADED', 409);
  }
  if (error || !stream) throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
  const reader = stream.getReader();
  const sample = Buffer.alloc(Math.min(64 * 1024, asset.bytes));
  const hash = createHash('sha256');
  let length = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      if (part.value.byteLength > asset.bytes - length) {
        throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_MISMATCH', 422);
      }
      if (length < sample.length) sample.set(part.value.subarray(0, sample.length - length), length);
      hash.update(part.value);
      length += part.value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const detected = await fileTypeFromBuffer(sample).catch(() => undefined);
  if (length !== asset.bytes || hash.digest('hex') !== asset.sha256 || detected?.mime !== asset.mime) {
    throw new HybridPublicationError('HYBRID_PUBLICATION_ASSET_MISMATCH', 422);
  }
}

async function requireThumbnailSupport(db: Admin) {
  const { data, error } = await db.rpc('hybrid_publication_thumbnail_ready');
  if (error || data !== true) throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
}

export async function executeHybridPublicationOperation(operation: HybridPublicationOperation) {
  if (operation.type !== 'status' && !hybridWorkspaceEnabled()) {
    throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
  }
  const db = createAdminSupabase();
  if (operation.type === 'capabilities') {
    const { data, error } = await db.rpc('hybrid_publication_capabilities', {
      p_actor: operation.actor_id,
      p_source_organization: operation.organization_id,
      p_source_slug: operation.organization_slug,
      p_instructor_email: operation.instructor_email,
    });
    if (error) databaseError(error);
    if (typeof data !== 'string') throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
    if (operation.course_thumbnail) await requireThumbnailSupport(db);
    const capability = {
      version: '2.0', instructor_id: data, ...(operation.course_thumbnail ? { course_thumbnail: true } : {}),
    };
    if (!operation.large_video) return capability;
    const limit = await db.rpc('hybrid_publication_large_video_limit');
    if (limit.error || typeof limit.data !== 'number' || limit.data <= HYBRID_ASSET_MAX_BYTES) {
      throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
    }
    return { ...capability, max_video_bytes: limit.data };
  }
  if (operation.type === 'status') {
    const { source } = operation;
    const { data, error } = await db.rpc('read_hybrid_publication_status', {
      p_actor: operation.actor_id, p_source_organization: source.organization_id,
      p_artifact: source.artifact_id, p_revision: source.revision, p_publication: source.publication_id,
    });
    if (error) databaseError(error);
    if (data !== 'RECEIVED' && data !== 'APPROVED' && data !== 'REJECTED') {
      throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
    }
    return { publication_id: source.publication_id, revision: source.revision, status: data };
  }
  if (operation.type === 'receive') {
    const { source, course, lessons } = operation.publication;
    if (course.thumbnail_url) await requireThumbnailSupport(db);
    if (lessons.some(lesson => lesson.activities.some(activity =>
      activity.type === 'ai_chat' && !dialogueActivityConfigSchema.safeParse(activity.configuration).success,
    ))) {
      throw new HybridPublicationError('HYBRID_PUBLICATION_INVALID_DIALOGUE', 400);
    }
    const { data, error } = await db.rpc('receive_hybrid_publication', {
      p_actor: operation.actor_id,
      p_source_organization: source.organization_id,
      p_artifact: source.artifact_id,
      p_revision: source.revision,
      p_publication: source.publication_id,
      p_payload: operation.publication,
    });
    if (error) databaseError(error);
    if (data !== 'RECEIVED' && data !== 'APPROVED' && data !== 'REJECTED') {
      throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
    }
    return { publication_id: source.publication_id, revision: source.revision, status: data };
  }

  const { source, asset } = operation;
  const status = await stage(db, operation, operation.type === 'reserve_asset' ? 'reserve' : 'inspect');
  if (status === 'VERIFIED') return { asset_id: asset.id, status };
  const storage = db.storage.from(BUCKET);
  const key = `${source.organization_id}/${source.artifact_id}/${source.publication_id}/${asset.id}/${asset.sha256}`;
  const incoming = `incoming/${key}`;
  if (operation.type === 'reserve_asset') {
    if (asset.bytes > HYBRID_ASSET_MAX_BYTES) {
      const existing = await storage.info(incoming);
      if (existing.data) return { asset_id: asset.id, status: 'UPLOADED' as const };
      if (existing.error?.status !== 404 && existing.error?.statusCode !== '404') {
        throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
      }
    }
    const { data, error } = await storage.createSignedUploadUrl(incoming, { upsert: false });
    if (error || !data?.signedUrl) throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
    return { asset_id: asset.id, status, upload_url: data.signedUrl };
  }

  const verified = `verified/${key}`;
  if (asset.bytes > HYBRID_ASSET_MAX_BYTES) {
    const previous = await storage.info(verified);
    if (previous.data) {
      await verifyLargeVideo(storage, verified, asset);
    } else {
      if (previous.error?.status !== 404 && previous.error?.statusCode !== '404') {
        throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
      }
      await verifyLargeVideo(storage, incoming, asset);
      const copy = await storage.copy(incoming, verified);
      // Si la copia perdió su respuesta, el siguiente intento verifica su destino.
      if (copy.error) throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
    }
    await stage(db, operation, 'confirm');
    return { asset_id: asset.id, status: 'VERIFIED' as const };
  }

  const bytes = await checkedBytes(storage, incoming, asset);
  await verifyAsset(bytes, asset);
  const { error } = await storage.upload(verified, bytes, { contentType: asset.mime, cacheControl: '0', upsert: false });
  if (error) {
    // La respuesta puede perderse después de una escritura efectiva. Solo se
    // registra custodia si la copia final ya existe y coincide byte a byte.
    try {
      await checkedBytes(storage, verified, asset);
    } catch {
      throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
    }
  }
  await stage(db, operation, 'confirm');
  return { asset_id: asset.id, status: 'VERIFIED' as const };
}
