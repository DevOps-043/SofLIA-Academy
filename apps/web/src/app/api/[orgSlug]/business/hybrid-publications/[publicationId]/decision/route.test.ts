// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const { liveContext, rpc } = vi.hoisted(() => ({ liveContext: vi.fn(), rpc: vi.fn() }));

vi.mock('@/features/live/server', () => {
  class LiveError extends Error {
    constructor(public status: number, message: string) { super(message); }
  }
  return {
    LiveError,
    liveContext,
    json: Response.json,
    handleLive: async (work: () => Promise<Response>) => {
      try {
        return await work();
      } catch (error) {
        return Response.json({}, { status: error instanceof LiveError ? error.status : 400 });
      }
    },
  };
});

vi.mock('@/lib/course-import/admin-client', () => ({ createAdminSupabase: () => ({ rpc }) }));

const publication = '10000000-0000-4000-8000-000000000001';
const course = '10000000-0000-4000-8000-000000000002';
const context = { params: Promise.resolve({ orgSlug: 'empresa-prueba', publicationId: publication }) };

function request(body: unknown, contentType = 'application/json') {
  return new Request('http://localhost/decision', {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: JSON.stringify(body),
  });
}

describe('decisión de publicación híbrida', () => {
  beforeEach(() => {
    vi.stubEnv('ACADEMY_HYBRID_PUBLICATION_ENABLED', 'true');
    vi.resetAllMocks();
    liveContext.mockResolvedValue({ isAdmin: true, userId: 'sesión', orgId: 'organización' });
    rpc.mockResolvedValue({ data: { status: 'APPROVED', course_id: course }, error: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('usa exclusivamente la identidad de la sesión y la organización resuelta', async () => {
    const response = await POST(request({ decision: 'APPROVED' }), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'APPROVED', course_id: course });
    expect(rpc).toHaveBeenCalledWith('decide_hybrid_publication', {
      p_actor: 'sesión', p_organization: 'organización', p_publication: publication, p_decision: 'APPROVED',
    });
  });

  it('deniega miembros sin administración antes de invocar el RPC', async () => {
    liveContext.mockResolvedValue({ isAdmin: false });
    expect((await POST(request({ decision: 'APPROVED' }), context)).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rechaza identidades declaradas en el cuerpo y solicitudes de formulario', async () => {
    expect((await POST(request({ decision: 'APPROVED', actor_id: 'otro' }), context)).status).toBe(400);
    expect((await POST(request({ decision: 'APPROVED' }, 'text/plain'), context)).status).toBe(415);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('expone conflicto para revisiones obsoletas y falla cerrado ante respuestas inválidas', async () => {
    rpc.mockResolvedValueOnce({ error: { message: 'HYBRID_PUBLICATION_STALE' } });
    expect((await POST(request({ decision: 'APPROVED' }), context)).status).toBe(409);
    rpc.mockResolvedValueOnce({ data: { status: 'APPROVED', course_id: null } });
    expect((await POST(request({ decision: 'APPROVED' }), context)).status).toBe(503);
  });
});
