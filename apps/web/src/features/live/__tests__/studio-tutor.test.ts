// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateAiText } from '@/lib/ai/providers/ai-text-gateway.server';
import { readWorkspace } from '../workspace.service';
import { readTutorAssets } from '../studio-tutor-assets.server';
import { readStudioTutorReplies, runStudioTutor } from '../studio-tutor.server';
import { emptyStudioState } from '../live-studio-domain';
import type { LiveContext } from '../server';
import type { LiveSession } from '../types';

vi.mock('@/lib/ai/providers/ai-text-gateway.server', () => ({ generateAiText: vi.fn() }));
vi.mock('../workspace.service', () => ({ readWorkspace: vi.fn() }));
vi.mock('../studio-tutor-assets.server', () => ({ readTutorAssets: vi.fn() }));

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const actor = { id: id(1), name: 'Participante', canManage: false, courseId: id(2), status: 'live' };
const session = { id: id(3), title: 'Clase de prueba', status: 'live' } as LiveSession;
const snapshot = { session, can_manage: false, policy: { version: 1, ai_enabled: true }, consent: { policy_version: 1, ai_enabled: true } };
const privateRequest = { type: 'soflia_private' as const, question: '¿Qué explica la actividad?', history: [] };

beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('tutor de Studio', () => {
  it('deniega el turno sin consentimiento y no consulta archivos ni al proveedor', async () => {
    vi.mocked(readWorkspace).mockResolvedValue({ ...snapshot, consent: null } as never);
    await expect(runStudioTutor({} as LiveContext, session, emptyStudioState(), actor, privateRequest)).rejects.toMatchObject({ status: 403 });
    expect(readTutorAssets).not.toHaveBeenCalled();
    expect(generateAiText).not.toHaveBeenCalled();
  });

  it('descarta la respuesta privada cuando el consentimiento cambia durante la generación', async () => {
    const state = emptyStudioState();
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { state }, error: null }) };
    const context = { db: { from: () => query } } as unknown as LiveContext;
    vi.mocked(readWorkspace).mockResolvedValueOnce(snapshot as never).mockResolvedValueOnce(snapshot as never)
      .mockResolvedValueOnce({ ...snapshot, consent: null } as never);
    vi.mocked(readTutorAssets).mockResolvedValue({ parts: [], included: [], unavailable: [] });
    vi.mocked(generateAiText).mockResolvedValue({ text: 'Una explicación' } as never);
    await expect(runStudioTutor(context, session, state, actor, privateRequest)).rejects.toMatchObject({ status: 403 });
    expect(generateAiText).toHaveBeenCalledOnce();
  });

  it('solo muestra turnos vinculados al par mensaje y autor visibles', async () => {
    const messages = [{ id: id(5), user_id: id(1) }] as ReturnType<typeof emptyStudioState>['messages'];
    const rows = [{ post_id: id(5), user_id: id(9), answer: 'Oculta' }, { post_id: id(5), user_id: id(1), answer: 'Visible' }];
    const query = { select: () => query, eq: () => query, not: () => query, in: () => query, limit: async () => ({ data: rows, error: null }) };
    const context = { db: { from: () => query } } as unknown as LiveContext;
    await expect(readStudioTutorReplies(context, session.id, messages)).resolves.toEqual([rows[1]]);
  });

  it('lee los metadatos de la escena con la firma de Storage y respeta el plazo de lectura', async () => {
    const assets = await vi.importActual<typeof import('../studio-tutor-assets.server')>('../studio-tutor-assets.server');
    const orgId = id(6);
    const path = [orgId, session.id, id(7)].join('/');
    const state = emptyStudioState();
    state.scenes = [{ id: id(7), name: 'Esquema', kind: 'image', title: 'Esquema', description: '', asset_path: path }];
    const metadata = vi.fn().mockResolvedValueOnce({ data: { size: 3, contentType: 'image/png' }, error: null });
    const download = vi.fn(() => ({ asStream: async () => ({ data: new ReadableStream({
      start(controller) { controller.enqueue(Uint8Array.of(1, 2, 3)); controller.close(); },
    }), error: null }) }));
    const context = { orgId, db: { storage: { from: () => ({ info: metadata, download }) } } } as unknown as LiveContext;
    expect(await assets.readTutorAssets(context, session.id, state, 'Esquema')).toMatchObject({ included: ['Esquema'] });
    expect(metadata).toHaveBeenCalledWith(path);
    expect(download).toHaveBeenCalledOnce();

    const deadline = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
    metadata.mockReturnValueOnce(new Promise(() => {}));
    const pending = assets.readTutorAssets(context, session.id, state, 'Esquema');
    deadline.abort();
    await expect(pending).resolves.toMatchObject({ unavailable: ['Esquema'], parts: [] });
    expect(download).toHaveBeenCalledOnce();
  });
});
