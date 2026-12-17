// @vitest-environment node
import { createHash, createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '@/lib/course-import/contracts/fixtures/hybrid-package-v2.json';

const backend = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), createSignedUploadUrl: vi.fn(), download: vi.fn(), upload: vi.fn(),
  info: vi.fn(), copy: vi.fn(),
  malware: vi.fn(), rateLimit: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/course-import/admin-client', () => ({
  createAdminSupabase: () => ({ rpc: backend.rpc, storage: { from: backend.from } }),
}));
vi.mock('@/lib/upload/antimalware.server', () => ({ scanUploadForMalware: backend.malware }));
vi.mock('@/lib/rate-limit/advanced-rate-limit', () => ({
  getClientIP: () => '192.0.2.1',
  RateLimitTier: { API_MUTATION: 'mutation' },
  rateLimitMiddleware: backend.rateLimit,
}));

import { POST } from '../route';

const secret = 'credencial-sintetica-de-pruebas';
const actor = '20000000-0000-4000-8000-000000000002';
const sample = Buffer.from('%PDF-1.7\n%archivo de prueba\n');
const asset = {
  ...fixture.assets[0], bytes: sample.length, sha256: createHash('sha256').update(sample).digest('hex'),
};
const operation = { actor_id: actor, source: fixture.source, asset };
const bucketKey = [fixture.source.organization_id, fixture.source.artifact_id, fixture.source.publication_id,
  asset.id, asset.sha256].join('/');

function request(body: string, signedBody = body, timestamp = Date.now()) {
  const signature = createHmac('sha256', secret).update(`hybrid-publication:v2:${timestamp}:${signedBody}`).digest('hex');
  return new Request('https://academy.example.test/api/internal/jobs/hybrid-publication', {
    method: 'POST', body,
    headers: { 'Content-Type': 'application/json', 'X-Soflia-Timestamp': String(timestamp), 'X-Soflia-Signature': `v2=${signature}` },
  });
}

function post(body: unknown) {
  return POST(request(JSON.stringify(body)));
}

function assetStream(bytes: Buffer) {
  return {
    asStream: async () => ({
      data: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } }),
      error: null,
    }),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('COURSEFORGE_API_KEY', secret);
  vi.stubEnv('ACADEMY_HYBRID_PUBLICATION_ENABLED', 'true');
  backend.from.mockReturnValue(backend);
  backend.download.mockImplementation(() => assetStream(sample));
  backend.upload.mockResolvedValue({ error: null });
  backend.info.mockResolvedValue({ data: null, error: { status: 404 } });
  backend.copy.mockResolvedValue({ data: {}, error: null });
  backend.createSignedUploadUrl.mockResolvedValue({ data: { signedUrl: 'https://storage.example.test/signed' }, error: null });
  backend.malware.mockResolvedValue({ status: 'clean' });
  backend.rpc.mockImplementation(async (_name: string, args: { p_operation?: string }) => ({
    data: args.p_operation === 'confirm' ? 'VERIFIED' : 'RESERVED', error: null,
  }));
});

afterEach(() => vi.unstubAllEnvs());

describe('recepción interna de publicación híbrida', () => {
  it('verifica los bytes de un MP4 grande por flujo antes de copiar en Storage', async () => {
    const first = Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex');
    const unit = Buffer.alloc(1024 * 1024);
    const hash = createHash('sha256').update(first);
    for (let n = 0; n < 26; n++) hash.update(unit);
    const video = { ...asset, mime: 'video/mp4', bytes: first.length + 26 * unit.length, sha256: hash.digest('hex') };
    backend.download.mockReturnValue({
      asStream: async () => ({
        data: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(first);
            for (let n = 0; n < 26; n++) controller.enqueue(unit);
            controller.close();
          },
        }),
        error: null,
      }),
    });
    expect((await post({ ...operation, type: 'confirm_asset', asset: video })).status).toBe(200);
    expect(backend.copy).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^incoming\//), expect.stringMatching(/^verified\//),
    );
    expect(backend.upload).not.toHaveBeenCalled();
    expect(backend.copy.mock.invocationCallOrder[0]).toBeLessThan(backend.rpc.mock.invocationCallOrder[1]);
    backend.copy.mockClear();
    expect((await post({ ...operation, type: 'confirm_asset', asset: { ...video, sha256: 'b'.repeat(64) } })).status).toBe(422);
    expect(backend.copy).not.toHaveBeenCalled();
  });

  it('reutiliza la carga grande en cuarentena cuando se reintenta la reserva', async () => {
    const video = { ...asset, mime: 'video/mp4', bytes: 26 * 1024 * 1024 };
    backend.info.mockResolvedValueOnce({ data: {}, error: null });
    const response = await post({ ...operation, type: 'reserve_asset', asset: video });
    expect(await response.json()).toEqual({ asset_id: video.id, status: 'UPLOADED' });
    expect(backend.createSignedUploadUrl).not.toHaveBeenCalled();
    expect(backend.download).not.toHaveBeenCalled();
  });

  it('detiene reservas y recepciones al pausar Academy y conserva la reconciliación', async () => {
    vi.stubEnv('ACADEMY_HYBRID_PUBLICATION_ENABLED', 'false');
    expect((await post({ type: 'reserve_asset', ...operation })).status).toBe(503);
    expect((await post({ type: 'receive', actor_id: actor, publication: fixture })).status).toBe(503);
    expect(backend.rpc).not.toHaveBeenCalled();
    expect(backend.from).not.toHaveBeenCalled();
    backend.rpc.mockResolvedValueOnce({ data: 'RECEIVED', error: null });
    expect((await post({ type: 'status', actor_id: actor, source: fixture.source })).status).toBe(200);
  });
  it('negocia capacidad firmada con el docente autorizado y sin tocar Storage', async () => {
    const instructor = fixture.course.instructor_id;
    const body = {
      type: 'capabilities', actor_id: actor, organization_id: fixture.source.organization_id,
      organization_slug: fixture.source.organization_slug, instructor_email: 'Docente@example.test',
    };
    backend.rpc.mockResolvedValueOnce({ data: instructor, error: null });
    const response = await post(body);
    expect(await response.json()).toEqual({ version: '2.0', instructor_id: instructor });
    expect(backend.rpc).toHaveBeenCalledWith('hybrid_publication_capabilities', {
      p_actor: actor, p_source_organization: fixture.source.organization_id,
      p_source_slug: fixture.source.organization_slug, p_instructor_email: 'docente@example.test',
    });
    expect(backend.from).not.toHaveBeenCalled();
    backend.rpc.mockResolvedValueOnce({ data: instructor, error: null })
      .mockResolvedValueOnce({ data: 256 * 1024 * 1024, error: null });
    const largeVideo = await post({ ...body, large_video: true });
    expect(await largeVideo.json()).toEqual({
      version: '2.0', instructor_id: instructor, max_video_bytes: 256 * 1024 * 1024,
    });
    expect(backend.rpc).toHaveBeenLastCalledWith('hybrid_publication_large_video_limit');
    backend.rpc.mockResolvedValueOnce({ error: { message: 'HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN' } });
    expect((await post(body)).status).toBe(409);
  });

  it('negocia portadas y bloquea su recepción si falta la migración', async () => {
    const instructor = fixture.course.instructor_id;
    const thumbnailUrl = 'https://example.supabase.co/storage/v1/object/public/thumbnails/organizations/'
      + fixture.source.organization_id + '/artifacts/' + fixture.source.artifact_id + '/' + asset.id + '.png';
    const publication = { ...fixture, course: { ...fixture.course, thumbnail_url: thumbnailUrl } };
    backend.rpc.mockResolvedValueOnce({ data: instructor, error: null })
      .mockResolvedValueOnce({ data: true, error: null });
    const response = await post({ type: 'capabilities', actor_id: actor, course_thumbnail: true,
      organization_id: fixture.source.organization_id, organization_slug: fixture.source.organization_slug,
      instructor_email: 'Docente@example.test' });
    expect(await response.json()).toEqual({ version: '2.0', instructor_id: instructor, course_thumbnail: true });

    backend.rpc.mockResolvedValueOnce({ data: false, error: null });
    expect((await post({ type: 'receive', actor_id: actor, publication })).status).toBe(503);
    expect(backend.rpc).not.toHaveBeenCalledWith('receive_hybrid_publication', expect.anything());

    backend.rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: 'RECEIVED', error: null });
    expect((await post({ type: 'receive', actor_id: actor, publication })).status).toBe(200);
    expect(backend.rpc).toHaveBeenLastCalledWith('receive_hybrid_publication', expect.objectContaining({ p_payload: publication }));
  });

  it('verifica los bytes exactos de la firma y deniega replays fuera de ventana', async () => {
    const body = JSON.stringify({ type: 'reserve_asset', ...operation });
    expect((await POST(request(body + ' ', body))).status).toBe(401);
    expect((await POST(request(body, body, Date.now() - 301_000))).status).toBe(401);
    expect(backend.rpc).not.toHaveBeenCalled();
  });

  it('autoriza la reserva antes de emitir un enlace de carga acotado', async () => {
    const response = await post({ type: 'reserve_asset', ...operation });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      status: 'RESERVED', asset_id: asset.id, upload_url: 'https://storage.example.test/signed',
    });
    expect(backend.rpc).toHaveBeenCalledWith('stage_hybrid_publication_asset', expect.objectContaining({
      p_actor: actor, p_operation: 'reserve', p_source_organization: fixture.source.organization_id,
    }));
    expect(backend.createSignedUploadUrl).toHaveBeenCalledWith(`incoming/${bucketKey}`, { upsert: false });
    backend.rpc.mockResolvedValue({ error: { message: 'HYBRID_PUBLICATION_FORBIDDEN' } });
    backend.createSignedUploadUrl.mockClear();
    expect((await post({ type: 'reserve_asset', ...operation })).status).toBe(403);
    expect(backend.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('valida bytes, tipo y antimalware y conserva una copia inmutable antes de confirmar', async () => {
    const response = await post({ type: 'confirm_asset', ...operation });
    expect(await response.json()).toEqual({ status: 'VERIFIED', asset_id: asset.id });
    expect(backend.download).toHaveBeenCalledWith(`incoming/${bucketKey}`, {}, expect.anything());
    expect(backend.malware).toHaveBeenCalledOnce();
    expect(backend.upload).toHaveBeenCalledWith(`verified/${bucketKey}`, sample, { upsert: false, cacheControl: '0', contentType: 'application/pdf' });
    expect(backend.upload.mock.invocationCallOrder[0]).toBeLessThan(backend.rpc.mock.invocationCallOrder[1]);
  });

  it('rechaza archivos alterados, etiquetados con otro MIME o sin escaneo disponible', async () => {
    backend.download.mockImplementationOnce(() => assetStream(Buffer.alloc(sample.length)));
    expect((await post({ type: 'confirm_asset', ...operation })).status).toBe(422);
    expect((await post({ type: 'confirm_asset', ...operation, asset: { ...asset, mime: 'image/png' } })).status).toBe(422);
    backend.malware.mockResolvedValue({ status: 'unavailable' });
    expect((await post({ type: 'confirm_asset', ...operation })).status).toBe(503);
    expect(backend.upload).not.toHaveBeenCalled();
    expect(backend.rpc.mock.calls.every(([, args]) => args.p_operation === 'inspect')).toBe(true);
  });

  it('reanuda confirmaciones sin repetir escrituras cuando el registro previo ya está asociado', async () => {
    backend.rpc.mockResolvedValue({ data: 'VERIFIED', error: null });
    const response = await post({ type: 'confirm_asset', ...operation });
    expect(await response.json()).toEqual({ status: 'VERIFIED', asset_id: asset.id });
    expect(backend.download).not.toHaveBeenCalled();
    expect(backend.upload).not.toHaveBeenCalled();
  });

  it('recupera una respuesta de carga perdida solo si la copia final coincide', async () => {
    backend.upload.mockResolvedValue({ error: { message: 'respuesta no disponible' } });
    expect((await post({ type: 'confirm_asset', ...operation })).status).toBe(200);
    expect(backend.download).toHaveBeenLastCalledWith(`verified/${bucketKey}`, {}, expect.anything());
    backend.download.mockImplementationOnce(() => assetStream(sample));
    backend.download.mockImplementationOnce(() => assetStream(Buffer.alloc(sample.length)));
    backend.rpc.mockClear();
    expect((await post({ type: 'confirm_asset', ...operation })).status).toBe(503);
    expect(backend.rpc).toHaveBeenCalledTimes(1);
  });

  it('devuelve una confirmación solo tras la recepción SQL y conserva el error de archivos pendientes', async () => {
    const publication = { ...fixture, assets: [asset] };
    const body = { type: 'receive', actor_id: actor, publication };
    backend.rpc.mockResolvedValueOnce({ data: 'RECEIVED', error: null });
    expect(await (await post(body)).json()).toEqual({
      publication_id: fixture.source.publication_id, revision: fixture.source.revision, status: 'RECEIVED',
    });
    expect(backend.rpc).toHaveBeenCalledWith('receive_hybrid_publication', expect.objectContaining({ p_payload: publication }));
    backend.rpc.mockResolvedValueOnce({ error: { message: 'HYBRID_PUBLICATION_ASSETS_PENDING' } });
    expect((await post(body)).status).toBe(409);
  });
});
