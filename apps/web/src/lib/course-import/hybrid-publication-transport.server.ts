import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { HYBRID_PUBLICATION_MAX_BYTES, hybridPublicationPackageSchema } from './contracts/hybrid-publication-package';
import { hybridPublicationAssetSchema } from './contracts/hybrid-publication-preparation';
import { hybridPublicationSourceSchema } from './contracts/hybrid-publication-route';

const PURPOSE = 'hybrid-publication:v2';
const SIGNATURE_MAX_AGE_MS = 5 * 60_000;
const MAX_ENVELOPE_BYTES = HYBRID_PUBLICATION_MAX_BYTES + 1024;
const actor = { actor_id: z.string().uuid().transform(id => id.toLowerCase()) };
const asset = { ...actor, source: hybridPublicationSourceSchema, asset: hybridPublicationAssetSchema };

const operationSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('capabilities'), ...actor,
    organization_id: actor.actor_id,
    organization_slug: z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    instructor_email: z.string().trim().email().max(254).transform(value => value.toLowerCase()),
    large_video: z.literal(true).optional(),
    course_thumbnail: z.literal(true).optional(),
  }).strict(),
  z.object({ type: z.literal('reserve_asset'), ...asset }).strict(),
  z.object({ type: z.literal('confirm_asset'), ...asset }).strict(),
  z.object({ type: z.literal('status'), ...actor, source: hybridPublicationSourceSchema }).strict(),
  z.object({ type: z.literal('receive'), ...actor, publication: hybridPublicationPackageSchema }).strict(),
]);
export type HybridPublicationOperation = z.infer<typeof operationSchema>;

export class HybridPublicationError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
  }
}

export async function readHybridPublicationOperation(
  request: Request,
  key: string | undefined,
  now = Date.now(),
): Promise<HybridPublicationOperation> {
  if (!key) throw new HybridPublicationError('HYBRID_PUBLICATION_UNAVAILABLE', 503);
  const timestamp = request.headers.get('x-soflia-timestamp') ?? '';
  const signature = request.headers.get('x-soflia-signature') ?? '';
  if (!/^\d{13}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > SIGNATURE_MAX_AGE_MS ||
    !/^v2=[a-f0-9]{64}$/.test(signature)) {
    throw new HybridPublicationError('HYBRID_PUBLICATION_INVALID_SIGNATURE', 401);
  }
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HybridPublicationError('HYBRID_PUBLICATION_INVALID', 415);
  }
  if (Number(request.headers.get('content-length')) > MAX_ENVELOPE_BYTES) {
    throw new HybridPublicationError('HYBRID_PUBLICATION_TOO_LARGE', 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new HybridPublicationError('HYBRID_PUBLICATION_INVALID', 400);
  const hash = createHmac('sha256', key).update(`${PURPOSE}:${timestamp}:`);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      bytes += part.value.byteLength;
      if (bytes > MAX_ENVELOPE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new HybridPublicationError('HYBRID_PUBLICATION_TOO_LARGE', 413);
      }
      hash.update(part.value);
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!timingSafeEqual(hash.digest(), Buffer.from(signature.slice(3), 'hex'))) {
    throw new HybridPublicationError('HYBRID_PUBLICATION_INVALID_SIGNATURE', 401);
  }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HybridPublicationError('HYBRID_PUBLICATION_INVALID', 400);
  }
  const operation = operationSchema.safeParse(body);
  if (!operation.success) throw new HybridPublicationError('HYBRID_PUBLICATION_INVALID', 400);
  return operation.data;
}
