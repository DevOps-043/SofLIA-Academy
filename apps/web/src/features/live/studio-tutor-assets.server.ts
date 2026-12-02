import 'server-only';
import type { Readable } from 'node:stream';
import JSZip from 'jszip';
import type { AiContentPart } from '@/lib/ai/providers/types';
import type { LiveContext } from './server';
import type { StudioState } from './live-studio.contract';
import { STUDIO_ASSET_BUCKET } from './studio-assets.server';

const maxFileBytes = 3 * 1024 * 1024;
const maxTurnBytes = 6 * 1024 * 1024;
const maxDocumentText = 12_000;
const textTypes = new Set(['text/plain', 'text/markdown', 'application/json']);
const visualTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const wordType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const slidesType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

type TutorAsset = { path: string; title: string; mime?: string; bytes?: number };

export function tutorAssetCandidates(state: StudioState, question: string): TutorAsset[] {
  const active = state.scenes.find(scene => scene.id === state.active_scene_id);
  const sceneSources = [active, ...state.scenes.filter(scene => scene !== active)].flatMap(scene =>
    scene?.asset_path && scene.kind === 'image' ? [{ path: scene.asset_path, title: scene.title }] : []);
  const evaluationPaths = new Set(state.materials.filter(item => item.kind === 'quiz').map(item => item.asset_path));
  const materials = state.materials.filter(item => !evaluationPaths.has(item.asset_path)).map(item => ({
    path: item.asset_path, title: item.name, mime: item.mime, bytes: item.bytes,
  }));
  const normalized = question.normalize('NFC').toLocaleLowerCase('es');
  const candidates = [...materials, ...sceneSources.filter(item => !evaluationPaths.has(item.path))];
  const byPath = new Map(candidates.map((item) => [item.path, item]));
  for (const material of materials) byPath.set(material.path, material);
  const mentioned = candidates.filter(item => item.title.length >= 3 && normalized.includes(item.title.toLocaleLowerCase('es')));
  return [...new Set([...mentioned, ...sceneSources, ...materials].map(item => item.path))]
    .flatMap(path => { const item = byPath.get(path); return item ? [item] : []; });
}

async function readDownload(stream: ReadableStream<Uint8Array>, limit: number): Promise<Buffer | undefined> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) return Buffer.concat(chunks, bytes);
      bytes += result.value.byteLength;
      if (bytes > limit) { await reader.cancel(); return undefined; }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
}

async function readOfficeText(buffer: Buffer, mime: string, signal: AbortSignal): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const files = mime === wordType
    ? zip.file(/^word\/document\.xml$/)
    : zip.file(/^ppt\/slides\/slide\d+\.xml$/).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).slice(0, 60);
  const fragments: string[] = [];
  let remaining = maxDocumentText;
  for (const file of files) {
    signal.throwIfAborted();
    const xmlChunks: Buffer[] = [];
    let bytes = 0;
    const stream = file.nodeStream() as Readable;
    for await (const chunk of stream) {
      signal.throwIfAborted();
      bytes += Buffer.byteLength(chunk);
      if (bytes > 512 * 1024) break;
      xmlChunks.push(chunk);
    }
    if (bytes > 512 * 1024) continue;
    const xml = Buffer.concat(xmlChunks).toString('utf8');
    const runs = [...xml.matchAll(/<(?:a|w):t(?:\s[^>]*)?>([^<]*)<\/(?:a|w):t>/g)]
      .map(match => match[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&'));
    if (!runs.length) continue;
    const text = runs.join(' ').trim().slice(0, remaining);
    if (!text) continue;
    fragments.push(mime === wordType ? text : file.name.split('/').at(-1)?.replace('.xml', ': ') + text);
    remaining -= text.length;
    if (remaining <= 0) break;
  }
  return fragments.join('\n');
}

async function waitForMetadata<T>(request: Promise<T>, signal: AbortSignal): Promise<T> {
  let onAbort: () => void = () => undefined;
  const cancellation = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([request, cancellation]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function readAsset(context: LiveContext, sessionId: string, item: TutorAsset, limit: number, signal: AbortSignal) {
  const prefix = [context.orgId, sessionId, ''].join('/');
  if (!item.path.startsWith(prefix) || !/^[a-f0-9-]{36}$/i.test(item.path.slice(prefix.length))) return undefined;
  const bucket = context.db.storage.from(STUDIO_ASSET_BUCKET);
  let mime = item.mime;
  let bytes = item.bytes;
  if (!mime || !bytes) {
    const { data, error } = await waitForMetadata(bucket.info(item.path), signal);
    if (error || !data) return undefined;
    mime = data.contentType;
    bytes = data.size;
  }
  if (!mime || !bytes || bytes > limit ||
    (!textTypes.has(mime) && !visualTypes.has(mime) && mime !== wordType && mime !== slidesType)) return undefined;
  const { data, error } = await bucket.download(item.path, {}, { signal, cache: 'no-store' }).asStream();
  if (!data || error) return undefined;
  const buffer = await readDownload(data, limit);
  if (!buffer?.length) return undefined;
  if (visualTypes.has(mime)) return { binary: { type: 'inlineData', mimeType: mime, data: buffer.toString('base64') } as const, size: buffer.length };
  const excerpt = (textTypes.has(mime) ? buffer.toString('utf8').slice(0, maxDocumentText) : await readOfficeText(buffer, mime, signal)).trim();
  return excerpt ? { excerpt, size: buffer.length } : undefined;
}

export async function readTutorAssets(context: LiveContext, sessionId: string, state: StudioState, question: string) {
  const parts: AiContentPart[] = [];
  const included: string[] = [];
  const unavailable: string[] = [];
  const signal = AbortSignal.timeout(5_000);
  let remaining = maxTurnBytes;
  for (const item of tutorAssetCandidates(state, question)) {
    const asset = signal.aborted ? undefined : await readAsset(context, sessionId, item, Math.min(remaining, maxFileBytes), signal).catch(() => undefined);
    if (!asset) { unavailable.push(item.title); continue; }
    remaining -= asset.size;
    included.push(item.title);
    if (asset.binary) {
      parts.push({ type: 'text', text: 'Archivo publicado: ' + JSON.stringify(item.title) }, asset.binary);
    } else {
      parts.push({ type: 'text', text: JSON.stringify({ archivo: item.title, extracto: asset.excerpt }) });
    }
  }
  return { parts, included, unavailable };
}
