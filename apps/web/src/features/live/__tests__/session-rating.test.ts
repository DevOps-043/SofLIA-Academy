// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveContext } from '../server';
import { emptyStudioState } from '../live-studio-domain';
import { executeStudio } from '../studio.service';
import { projectStudioResponse } from '../studio-response';
import { studioOperationSchema, studioResponseSchema, studioSnapshotSchema } from '../live-studio.contract';

const mocks = vi.hoisted(() => ({ liveSession: vi.fn(), liveActorContext: vi.fn() }));
vi.mock('../server', async () => ({ ...(await vi.importActual('../errors')), liveSession: mocks.liveSession, liveActorContext: mocks.liveActorContext }));

const org = '00000000-0000-4000-8000-000000000001', session = '00000000-0000-4000-8000-000000000031';
const learner = '00000000-0000-4000-8000-000000000013', teacher = '00000000-0000-4000-8000-000000000011';
const savedRating = { rating: 4, comment: 'Gracias', updated_at: '2026-12-14T15:00:00.123456+00:00' };

function context(rpc = vi.fn(), rating: unknown = null) {
  const state = emptyStudioState();
  const db = {
    rpc,
    from: vi.fn((table: string) => {
      const chain = {
        select: () => chain, eq: () => chain,
        single: async () => ({ data: { display_name: 'Alumno' }, error: null }),
        maybeSingle: async () => ({
          data: table === 'live_studio_state' ? { state } : table === 'organizations' ? { is_active: true } : table === 'live_session_ratings' ? rating : null,
          error: null,
        }),
      };
      return chain;
    }),
  };
  return { db, userId: learner, orgId: org, isAdmin: false, canTeach: false, instructor: null } as unknown as LiveContext;
}
function session_(status = 'live', instructor = teacher) {
  return { session: { id: session, course_id: org, instructor_id: instructor, status, title: 'Clase' }, canManage: instructor === learner };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.liveSession.mockResolvedValue(session_());
});

describe('operación rate desde Hub', () => {
  it('valida el contrato exacto: 1–5 enteros, comentario recortado y sin claves extra', () => {
    expect(studioOperationSchema.parse({ type: 'rate', rating: 5, comment: '  Excelente  ' })).toEqual({ type: 'rate', rating: 5, comment: 'Excelente' });
    expect(studioOperationSchema.safeParse({ type: 'rate', rating: 4 }).success).toBe(true);
    for (const invalid of [{ rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: 4, comment: 'x'.repeat(1001) }, { rating: 4, user_id: learner }])
      expect(studioOperationSchema.safeParse({ type: 'rate', ...invalid }).success).toBe(false);
    expect(studioResponseSchema.safeParse({ rating: { rating: 4, comment: null, updated_at: '2026-12-14T15:00:00.000Z' } }).success).toBe(true);
    expect(studioResponseSchema.safeParse({ rating: { rating: 4, comment: null, updated_at: '2026-12-14T15:00:00+00:00' } }).success).toBe(false);
  });

  it('guarda la calificación del participante mediante el RPC autorizado y devuelve { rating } con fecha ISO', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: savedRating, error: null });
    const ctx = context(rpc);
    const response = await executeStudio(ctx, session, { type: 'rate', rating: 4, comment: 'Gracias' });
    expect(rpc).toHaveBeenCalledWith('live_rate_session', { p_org: org, p_user: learner, p_session: session, p_rating: 4, p_comment: 'Gracias' });
    expect(response).toEqual({ rating: { rating: 4, comment: 'Gracias', updated_at: '2026-12-14T15:00:00.123Z' } });
    await executeStudio(ctx, session, { type: 'rate', rating: 2 });
    expect(rpc).toHaveBeenLastCalledWith('live_rate_session', expect.objectContaining({ p_rating: 2, p_comment: null }));
  });

  it('rechaza al instructor y las sesiones canceladas antes de escribir', async () => {
    const rpc = vi.fn();
    mocks.liveSession.mockResolvedValue(session_('live', learner));
    await expect(executeStudio(context(rpc), session, { type: 'rate', rating: 5 })).rejects.toMatchObject({ status: 403 });
    mocks.liveSession.mockResolvedValue(session_('cancelled'));
    await expect(executeStudio(context(rpc), session, { type: 'rate', rating: 5 })).rejects.toMatchObject({ status: 409 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('traduce las negativas del SQL a errores In Live', async () => {
    for (const [code, status] of [['RATING_CLOSED', 409], ['LIVE_FORBIDDEN', 403], ['RATING_INSTRUCTOR', 403], ['RATING_INVALID', 400], ['otro fallo', 503]] as const) {
      const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: code } });
      await expect(executeStudio(context(rpc), session, { type: 'rate', rating: 3 })).rejects.toMatchObject({ status });
    }
  });
});

describe('my_rating en el snapshot negociado', () => {
  it('solo lee y entrega la calificación propia con la cabecera de calificación', async () => {
    mocks.liveActorContext.mockImplementation(async () => context(vi.fn(), savedRating));
    const legacyContext = context(vi.fn(), savedRating);
    const snapshotOf = (response: unknown) => (response as { snapshot?: Record<string, unknown> }).snapshot;
    const legacy = snapshotOf(await executeStudio(legacyContext, session, { type: 'snapshot' }));
    expect(legacy).not.toHaveProperty('my_rating');
    expect(vi.mocked(legacyContext.db.from).mock.calls.map(([table]) => table)).not.toContain('live_session_ratings');
    const modern = snapshotOf(await executeStudio(context(vi.fn(), savedRating), session, { type: 'snapshot' }, { rating: true }));
    expect(modern?.my_rating).toEqual({ rating: 4, comment: 'Gracias', updated_at: '2026-12-14T15:00:00.123Z' });
    expect(studioSnapshotSchema.safeParse(modern).success).toBe(true);
  });

  it('la proyección retira my_rating si el cliente no negoció la cabecera', () => {
    const snapshot = studioSnapshotSchema.parse({
      session_id: session, user_id: learner, can_manage: false, title: 'Clase', server_time: '2026-12-14T15:00:00.000Z',
      state: (({ engine_payload_hash, published_document_ids, ...state }) => { void engine_payload_hash; void published_document_ids; return state; })(emptyStudioState()),
      asset_urls: {}, my_rating: { rating: 5, comment: null, updated_at: '2026-12-14T15:00:00.000Z' },
    });
    expect(projectStudioResponse({ snapshot }).snapshot).not.toHaveProperty('my_rating');
    expect(projectStudioResponse({ snapshot }, { participation: true, tutor: true }).snapshot).not.toHaveProperty('my_rating');
    expect(projectStudioResponse({ snapshot }, { rating: true }).snapshot).toHaveProperty('my_rating.rating', 5);
  });
});
