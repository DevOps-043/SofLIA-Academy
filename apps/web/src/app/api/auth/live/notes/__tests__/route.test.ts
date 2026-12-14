// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { LiveError } from '@/features/live/errors';
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), org: vi.fn(), actor: vi.fn(), session: vi.fn(), execute: vi.fn(), limit: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ auth: { getUser: mocks.getUser }, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.org }) }) }) }) }));
vi.mock('@/lib/rate-limit/advanced-rate-limit', () => ({ rateLimitMiddleware: mocks.limit, RateLimitTier: { API_READ: 'read', API_MUTATION: 'write', AI_GENERATION: 'ai' } }));
vi.mock('@/features/live/server', async () => ({ ...await vi.importActual<typeof import('@/features/live/server')>('@/features/live/server'), liveActorContext: mocks.actor, liveSession: mocks.session }));
vi.mock('@/features/live/live-notes.service', () => ({ executeLiveNotes: mocks.execute }));
import { POST } from '../route';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const sessionId = id(31);
const liveSession = { id: sessionId, course_id: id(21), title: 'Clase', status: 'live' };
const input = { organization_slug: 'acme', session_id: sessionId, operation: { type: 'context' } };
const create = { type: 'create', lesson_id: id(41), title: 'Respuesta de SofLIA', kind: 'tutor_answer', question: '¿Qué es?', text: 'Una explicación' };
const options = { organizationSlug: 'acme', origin: 'https://learning.test' };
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

  it('rechaza curso, identidad, campos adicionales o valores inválidos enviados por el cliente', async () => {
    for (const body of [
      { ...input, course_id: id(99) },
      { ...input, user_id: 'otro' },
      { ...input, operation: { type: 'list', course_id: id(99) } },
      { ...input, operation: { ...create, source: 'manual' } },
      { ...input, operation: { type: 'delete', note_id: 'no-es-uuid' } },
      { ...input, operation: { type: 'get' } },
      { ...input, operation: { type: 'update', note_id: id(51), enrollment_id: id(9) } },
      { ...input, operation: { type: 'update', note_id: id(51), tags: Array(21).fill('IA') } },
      { ...input, operation: { type: 'assist', note_id: id(51), action: 'translate' } },
      { ...input, operation: { type: 'assist', note_id: id(51), action: 'explain', prompt: 'x'.repeat(1001) } },
      { ...input, operation: { ...create, text: undefined, content_html: 'x'.repeat(80_001) } },
    ]) expect((await POST(request(body))).status).toBe(400);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('acepta HTML enriquecido de 80 000 caracteres y limita el cuerpo a 128 KiB', async () => {
    const html = { ...create, text: undefined, content_html: 'x'.repeat(80_000) };
    expect((await POST(request({ ...input, operation: html }))).status).toBe(200);
    expect(mocks.execute).toHaveBeenCalledWith(expect.anything(), liveSession, html, options);

    mocks.execute.mockClear();
    const response = await POST(request({ ...input, operation: { ...html, title: 'x'.repeat(200) }, padding: 'x'.repeat(60_000) }));
    expect(response.status).toBe(413);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    [{ type: 'context' }, 'read'],
    [{ type: 'list', query: 'prompt', tag: 'Clase en vivo' }, 'read'],
    [{ type: 'get', note_id: id(51) }, 'read'],
    [create, 'write'],
    [{ type: 'update', note_id: id(51), title: 'Nuevo título' }, 'write'],
    [{ type: 'delete', note_id: id(51) }, 'write'],
    [{ type: 'assist', note_id: id(51), action: 'summarize' }, 'ai'],
  ])('aplica el presupuesto por usuario según la operación %#', async (operation, tier) => {
    expect((await POST(request({ ...input, operation }))).status).toBe(200);
    expect(mocks.limit).toHaveBeenCalledWith(expect.anything(), tier, 'student');
  });

  it('respeta el límite de solicitudes sin consultar la sesión', async () => {
    mocks.limit.mockReturnValueOnce({ body: '{"error":"Demasiadas solicitudes"}', status: 429, headers: { 'Retry-After': '30' } });
    const response = await POST(request({ ...input, operation: { type: 'assist', note_id: id(51), action: 'explain' } }));
    expect(response.status).toBe(429);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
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
    expect(mocks.execute).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student' }), liveSession, create, options);
  });

  it('un asistente sin inscripción al curso pasa la verificación de la sesión y llega al libro de apuntes', async () => {
    // Audiencia de organización o seleccionada: live_participant_allowed lo autoriza sin inscripción.
    mocks.session.mockResolvedValueOnce({ session: liveSession, canManage: false });
    mocks.execute.mockResolvedValueOnce({ deleted: true });
    const response = await POST(request({ ...input, operation: { type: 'delete', note_id: id(51) } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
  });

  it('propaga los códigos del libro de apuntes y del asistente', async () => {
    mocks.execute.mockRejectedValueOnce(new LiveError(422, 'La lección no pertenece al curso indicado.'));
    const response = await POST(request({ ...input, operation: create }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: 'La lección no pertenece al curso indicado.' });

    mocks.execute.mockRejectedValueOnce(new LiveError(400, 'Escribe el contenido del apunte.'));
    expect((await POST(request({ ...input, operation: { ...create, text: undefined } }))).status).toBe(400);

    mocks.execute.mockRejectedValueOnce(new LiveError(503, 'SofLIA no pudo responder en este momento.'));
    expect((await POST(request({ ...input, operation: { type: 'assist', note_id: id(51), action: 'improve' } }))).status).toBe(503);
  });
});
