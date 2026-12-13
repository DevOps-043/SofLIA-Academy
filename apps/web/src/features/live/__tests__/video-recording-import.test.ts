// @vitest-environment node
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ingestVideoRecording, loadVideoRecording, reconcileVideoRecordings } from '../recordings/video.server';
import { endVideoSession } from '../video-sdk.server';
import { POST } from '@/app/api/internal/jobs/zoom-video/route';

const mocked = vi.hoisted(() => ({ client: undefined as unknown }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => mocked.client }));

const id = '00000000-0000-4000-8000-000000000031';
const name = `soflia_${id}`;
const file = { id: 'mp4', file_type: 'MP4', file_size: 500, recording_type: 'shared_screen_with_speaker_view', recording_start: '2026-12-12T18:00:00Z', recording_end: '2026-12-12T19:00:00Z', status: 'completed' };
// Zoom omite session_key en las aulas que Learning crea por REST.
const keyless = { session_id: 'instancia', session_name: name, start_time: '2026-12-12T18:00:00Z', recording_files: [file] };

/** Supabase simulado: credenciales encontradas solo por el ID o por cuenta y nombre registrados. */
function fakeDb() {
  const lookups: [string, unknown][][] = [];
  const from = vi.fn((table: string) => {
    const filters: [string, unknown][] = [];
    const resolve = () => {
      if (table === 'live_sessions') return { video_provider: 'zoom-video' };
      if (table === 'live_recording_cursors') return { host_id: 'video:cuenta' };
      if (table !== 'live_video_credentials') return null;
      lookups.push(filters);
      const match = filters.every(([column, value]) => ({ session_id: id, session_name: name, account_id: 'cuenta' } as Record<string, unknown>)[column] === value);
      return match ? { session_id: id, session_name: name, remote_id: 'remota', password: 'abc123', account_id: 'cuenta' } : null;
    };
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'update', 'gt']) query[method] = vi.fn(() => query);
    query.eq = vi.fn((column: string, value: unknown) => { filters.push([column, value]); return query; });
    query.maybeSingle = query.single = vi.fn(async () => ({ data: resolve(), error: null }));
    query.then = (done: (value: unknown) => unknown) => done({ data: resolve(), error: null });
    return query;
  });
  const rpc = vi.fn(async (fn: string) => ({
    data: fn === 'live_recording_claim_cursor' ? [{ lease_id: 'turno', from_date: '2026-12-05', to_date: '2026-12-12', next_page_token: '' }] : 'run',
    error: null,
  }));
  return { from, rpc, lookups };
}
const ingests = (db: ReturnType<typeof fakeDb>) => db.rpc.mock.calls.filter(([fn]) => fn === 'live_recording_ingest');

beforeEach(() => {
  for (const [key, value] of Object.entries({ ZOOM_VIDEO_SDK_KEY: 'sdk', ZOOM_VIDEO_SDK_SECRET: 'secreto', ZOOM_VIDEO_ACCOUNT_ID: 'cuenta', ZOOM_VIDEO_API_KEY: 'api', LIVE_VIDEO_PROVIDER: 'zoom-video', ZOOM_VIDEO_RECORDING_PRIVACY_APPROVED: 'true' })) vi.stubEnv(key, value);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('grabaciones Video SDK sin clave personalizada', () => {
  it('vincula la grabación por cuenta y nombre registrados', async () => {
    const db = fakeDb();
    expect(await ingestVideoRecording(db as never, keyless)).toBe(true);
    expect(db.lookups[0]).toEqual([['account_id', 'cuenta'], ['session_name', name]]);
    expect(ingests(db)[0][1]).toMatchObject({ p_session: id, p_uuid: 'instancia', p_event: 'recording.completed' });
    expect(await ingestVideoRecording(db as never, { ...keyless, session_name: 'soflia_ajena' })).toBe(false);
    vi.stubEnv('ZOOM_VIDEO_ACCOUNT_ID', 'otra');
    expect(await ingestVideoRecording(db as never, keyless)).toBe(false);
    expect(ingests(db)).toHaveLength(1);
  });

  it('una clave presente sigue mandando sobre el nombre', async () => {
    const db = fakeDb();
    expect(await ingestVideoRecording(db as never, { ...keyless, session_key: '00000000-0000-4000-8000-000000000032' })).toBe(false);
    expect(db.lookups[0]).toEqual([['session_id', '00000000-0000-4000-8000-000000000032']]);
  });

  it('descarga una instancia sin clave y rechaza otra aula por nombre', async () => {
    const db = fakeDb();
    const run = { session_id: id, account_id: 'video:cuenta', host_id: 'video:cuenta', provider_uuid: 'instancia' } as never;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...keyless, download_access_token: 'temporal' }))));
    await expect(loadVideoRecording(db as never, run)).resolves.toMatchObject({ id, downloadToken: 'temporal' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...keyless, session_name: 'soflia_ajena', download_access_token: 'temporal' }))));
    await expect(loadVideoRecording(db as never, run)).rejects.toThrow('otra aula');
  });

  it('el reconciliador importa aulas sin clave, ignora otras apps y no se bloquea por una inválida', async () => {
    const db = fakeDb();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ sessions: [
      { ...keyless, session_id: 'otra-app', session_name: 'demo-externa' },
      { session_id: 'rota', session_name: 'soflia_rota', recording_files: [] },
      keyless,
      { ...keyless, session_id: 'clave-ajena', session_key: 'no-uuid' },
    ] }))));
    expect(await reconcileVideoRecordings(db as never)).toBe(1);
    expect(ingests(db).map(([, args]) => (args as { p_uuid: string }).p_uuid)).toEqual(['instancia']);
    const cursorUpdates = db.from.mock.results.map(result => result.value as { update: ReturnType<typeof vi.fn> })
      .flatMap(query => query.update.mock.calls.map(([values]) => values as { window_complete?: boolean }));
    expect(cursorUpdates.some(values => values.window_complete === true)).toBe(true);
  });

  it('termina la instancia viva del aula aunque Zoom omita la clave', async () => {
    const db = fakeDb();
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ sessions: [
      { id: 'viva', session_name: name },
      { id: 'ajena', session_name: 'soflia_ajena' },
      { id: 'otra-clave', session_name: name, session_key: '00000000-0000-4000-8000-000000000032' },
    ] }))).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);
    await endVideoSession({ db } as never, { id, status: 'live' } as never);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toBe('https://api.zoom.us/v2/videosdk/sessions/viva/status');
  });
});

describe('webhook session.recording_completed', () => {
  const secret = 'video_secreto_sintetico';
  function signed(body: unknown) {
    const raw = JSON.stringify(body), timestamp = String(Math.floor(Date.now() / 1000));
    const signature = 'v0=' + createHmac('sha256', secret).update(`v0:${timestamp}:${raw}`).digest('hex');
    return new NextRequest('https://academy.test/api/internal/jobs/zoom-video', { method: 'POST', headers: { 'x-zm-request-timestamp': timestamp, 'x-zm-signature': signature }, body: raw });
  }
  const delivery = (object: unknown, account = 'cuenta') => ({ event: 'session.recording_completed', event_ts: Date.now(), payload: { account_id: account, object }, download_token: 'no-se-guarda' });

  it('registra la grabación al recibir el aviso firmado de la cuenta', async () => {
    vi.stubEnv('ZOOM_VIDEO_WEBHOOK_SECRET_TOKEN', secret);
    const db = fakeDb(); mocked.client = db;
    const response = await POST(signed(delivery({ ...keyless, recording_files: [{ ...file, download_url: 'https://zoom.us/privado' }] })));
    expect(response.status).toBe(200);
    expect(ingests(db)).toHaveLength(1);
    expect(JSON.stringify(db.rpc.mock.calls)).not.toMatch(/https:|no-se-guarda/);
  });

  it('no registra avisos de otra cuenta ni de otra aula', async () => {
    vi.stubEnv('ZOOM_VIDEO_WEBHOOK_SECRET_TOKEN', secret);
    const db = fakeDb(); mocked.client = db;
    expect((await POST(signed(delivery(keyless, 'otra')))).status).toBe(403);
    expect((await POST(signed(delivery({ ...keyless, session_name: 'soflia_ajena' })))).status).toBe(200);
    expect(ingests(db)).toHaveLength(0);
  });
});
