// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { LiveError } from '@/features/live/errors';
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), org: vi.fn(), actor: vi.fn(), session: vi.fn(), execute: vi.fn(), limit: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ auth: { getUser: mocks.getUser }, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.org }) }) }) }) }));
vi.mock('@/lib/rate-limit/advanced-rate-limit', () => ({ rateLimitMiddleware: mocks.limit, RateLimitTier: { API_READ: 'read', API_MUTATION: 'write' } }));
vi.mock('@/features/live/server', async () => ({ ...await vi.importActual<typeof import('@/features/live/server')>('@/features/live/server'), liveActorContext: mocks.actor, liveSession: mocks.session }));
vi.mock('@/features/live/live-notes.service', () => ({ executeLiveNotes: mocks.execute }));
import { POST } from '../route';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const sessionId = id(31);
const liveSession = { id: sessionId, course_id: id(21), title: 'Clase', status: 'live' };
const input = { organization_slug: 'acme', session_id: sessionId, operation: { type: 'context' } };
const create = { type: 'create', lesson_id: id(41), title: 'Respuesta de SofLIA', kind: 'tutor_answer', question: '¿Qué es?', text: 'Una explicación' };
const bearer = [
  Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url'),
  Buffer.from(JSON.stringify({ sub: 'student' })).toString('base64url'),
  Buffer.from('sig').toString('base64url'),
].join('.');
function request(body: unknown = input, token = bearer) {
  return new NextRequest('https://learning.test/api/auth/live/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'student' } }, error: null });
  mocks.org.mockResolvedValue({ data: { id: 'org', is_active: true }, error: null });
  mocks.actor.mockResolvedValue({ userId: 'student', orgId: 'org' });
  mocks.session.mockResolvedValue({ session: liveSession, canManage: false });
  mocks.limit.mockReturnValue(null);
  mocks.execute.mockResolvedValue({ course: { id: id(21), title: 'IA aplicada' }, lessons: [] });
});

describe('apuntes de la clase desde Hub', () => {
  it('requiere bearer verificado antes de leer el cuerpo o consultar apuntes', async () => {
    expect((await POST(request(input, ''))).status).toBe(401);
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: {} });
    expect((await POST(request())).status).toBe(401);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('rechaza curso, identidad o campos adicionales enviados por el cliente', async () => {
    for (const body of [
      { ...input, course_id: id(99) },
      { ...input, user_id: 'otro' },
      { ...input, operation: { type: 'list', course_id: id(99) } },
      { ...input, operation: { ...create, source: 'manual' } },
      { ...input, operation: { type: 'delete', note_id: 'no-es-uuid' } },
    ]) expect((await POST(request(body))).status).toBe(400);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('limita el cuerpo a 64 KiB', async () => {
    const response = await POST(request({ ...input, operation: { ...create, text: 'x'.repeat(70_000) } }));
    expect(response.status).toBe(413);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    [{ type: 'context' }, 'read'],
    [{ type: 'list' }, 'read'],
    [create, 'write'],
    [{ type: 'delete', note_id: id(51) }, 'write'],
  ])('aplica el presupuesto por usuario según la operación %#', async (operation, tier) => {
    expect((await POST(request({ ...input, operation }))).status).toBe(200);
    expect(mocks.limit).toHaveBeenCalledWith(expect.anything(), tier, 'student');
  });

  it('respeta el límite de solicitudes sin consultar la sesión', async () => {
    mocks.limit.mockReturnValueOnce({ body: '{"error":"Demasiadas solicitudes"}', status: 429, headers: { 'Retry-After': '30' } });
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.session).not.toHaveBeenCalled();
  });

  it('verifica asistencia a la sesión y usa la sesión del servidor', async () => {
    mocks.session.mockRejectedValueOnce(new LiveError(403, 'No tienes acceso a esta sesión. Solicita acceso al instructor.'));
    expect((await POST(request())).status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();

    const response = await POST(request({ ...input, operation: create }));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.actor).toHaveBeenCalledWith('student', 'org');
    expect(mocks.session).toHaveBeenLastCalledWith(expect.objectContaining({ userId: 'student' }), sessionId);
    expect(mocks.execute).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student' }), liveSession, create);
  });

  it('propaga los códigos del libro de apuntes', async () => {
    mocks.execute.mockRejectedValueOnce(new LiveError(422, 'La lección no pertenece al curso indicado.'));
    const response = await POST(request({ ...input, operation: create }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: 'La lección no pertenece al curso indicado.' });
  });
});
