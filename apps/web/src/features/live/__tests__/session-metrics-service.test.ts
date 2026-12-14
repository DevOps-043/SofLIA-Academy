// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveContext } from '../server';
import { LiveError } from '../errors';
import { emptyStudioState } from '../live-studio-domain';
import { sessionMetricsSchema } from '../session-metrics.contract';
import { readSessionMetrics } from '../services/session-metrics.service';
import { generateSessionInsights, SESSION_INSIGHTS_COOLDOWN_MS } from '../services/session-insights/generate.server';

const mocks = vi.hoisted(() => ({ liveSession: vi.fn(), outline: vi.fn(), generate: vi.fn(), available: vi.fn() }));
vi.mock('../server', async () => ({ ...(await vi.importActual('../errors')), liveSession: mocks.liveSession }));
vi.mock('../live-notes.service', () => ({ LIVE_NOTE_TAG: 'Clase en vivo', LIVE_NOTE_TUTOR_TAG: 'SofLIA' }));
vi.mock('../live-course-outline.server', () => ({ readLiveCourseOutline: mocks.outline }));
vi.mock('@/lib/ai/providers/ai-text-gateway.server', () => ({ generateAiText: mocks.generate, isAiPurposeAvailable: mocks.available }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const org = id(1), teacher = id(11), ana = id(12), beto = id(13), carla = id(14), lesson = id(40), practice = id(50), session = id(31);

type Call = { table: string; method: string; args: unknown[] };
function fakeDb(rows: Record<string, unknown>) {
  const calls: Call[] = [];
  const upserts: unknown[] = [];
  const db = {
    rpc: vi.fn(async () => ({ data: { total: 10, matching: 10, members: [], has_more: false, course_total: 10, organization_total: 30 }, error: null })),
    from(table: string) {
      const result = () => ({ data: rows[table] ?? (table.endsWith('s') ? [] : null), error: null });
      const chain: Record<string, unknown> = {
        maybeSingle: async () => { const value = result(); return { ...value, data: Array.isArray(value.data) ? value.data[0] ?? null : value.data }; },
        upsert: async (value: unknown) => { upserts.push(value); return { data: null, error: null }; },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
      };
      for (const method of ['select', 'eq', 'in', 'not', 'order', 'limit', 'gte', 'lte', 'contains'])
        chain[method] = (...args: unknown[]) => { calls.push({ table, method, args }); return chain; };
      return chain;
    },
  };
  return { db, calls, upserts };
}
function context(db: unknown) { return { db, userId: teacher, orgId: org, isAdmin: false, canTeach: true, instructor: null } as unknown as LiveContext; }
const liveSession = { id: session, organization_id: org, course_id: id(21), instructor_id: teacher, title: 'Clase de riesgos', description: '', starts_at: '2026-12-14T15:00:00.000Z', duration_minutes: 60, status: 'ended', zoom_meeting_id: null, created_at: '2026-12-01T00:00:00.000Z' };

function classroom() {
  const state = emptyStudioState();
  state.practices = [{ id: practice, title: 'Matriz', instructions: 'Completa la matriz' }];
  state.submissions = [{ practice_id: practice, user_id: ana, content: 'Listo', created_at: '2026-12-14T15:20:00.000Z' }];
  return state;
}
function sources(extra: Record<string, unknown> = {}) {
  return fakeDb({
    live_studio_state: { state: classroom() },
    live_attendance: [{ user_id: ana, present_seconds: 1200 }, { user_id: beto, present_seconds: 600 }, { user_id: carla, present_seconds: 60 }],
    live_session_presence_peaks: { peak_connected: 3, peak_at: '2026-12-14T15:10:00.000Z' },
    live_workspace_policies: { retention_days: 14 },
    live_session_ratings: [{ rating: 5, comment: 'Clara', updated_at: '2026-12-14T16:00:00+00:00' }],
    live_studio_chat_log: [{ message_id: id(60), user_id: beto, instructor: false, question: true, content: '¿Y los proveedores?', created_at: '2026-12-14T15:05:00+00:00' }],
    live_studio_private_tutor_turns: [{ user_id: carla, question: '¿Qué es un riesgo residual?' }],
    user_lesson_notes: [{ user_id: ana, note_tags: ['Clase en vivo', 'SofLIA'] }, { user_id: beto, note_tags: ['Clase en vivo'] }],
    users: [{ id: beto, display_name: 'Beto Díaz', first_name: null, last_name: null, username: null }, { id: carla, display_name: null, first_name: 'Carla', last_name: 'Ruiz', username: null }],
    ...extra,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.liveSession.mockResolvedValue({ session: liveSession, canManage: true });
  mocks.outline.mockResolvedValue({ id: liveSession.course_id, title: 'Curso', description: '', lessons: [{ id: lesson, title: 'Lección', published: true }] });
});

describe('servicio de métricas', () => {
  it('exige permiso de gestión, combina las fuentes y no expone autores de consultas privadas', async () => {
    const { db, calls } = sources();
    const metrics = sessionMetricsSchema.parse(await readSessionMetrics(context(db), session));
    expect(mocks.liveSession).toHaveBeenCalledWith(expect.anything(), session, true);
    expect(metrics).toMatchObject({
      retention_days: 14,
      attendance: { source: 'recorded', enrolled: 10, attendees: 3, rate: 30, peak_connected: 3, average_minutes: 10.3 },
      rating: { count: 1, average: 5, comments: [], comments_hidden: true },
      chat: { coverage: 'full', messages: 1, questions: 1 },
      soflia: { private: { questions: 1, askers: 1, details_hidden: true, examples: [] } },
      notes: { created: 2, participants: 2, from_soflia: 1 },
    });
    expect(metrics.activities.practices[0].missing.map(item => item.name).sort()).toEqual(['Beto Díaz', 'Carla Ruiz']);
    expect(JSON.stringify(metrics.soflia)).not.toContain(carla);
    // Los apuntes se filtran por organización, lecciones del curso, etiqueta y ventana; nunca se lee su contenido.
    const notes = calls.filter(call => call.table === 'user_lesson_notes');
    expect(notes).toEqual(expect.arrayContaining([
      { table: 'user_lesson_notes', method: 'select', args: ['user_id,note_tags'] },
      { table: 'user_lesson_notes', method: 'eq', args: ['organization_id', org] },
      { table: 'user_lesson_notes', method: 'in', args: ['lesson_id', [lesson]] },
      { table: 'user_lesson_notes', method: 'contains', args: ['note_tags', ['Clase en vivo']] },
    ]));
  });

  it('propaga la negativa a quien no gestiona la sesión sin leer datos', async () => {
    const { db, calls } = sources();
    mocks.liveSession.mockRejectedValue(new LiveError(403, 'Esta sesión pertenece a otro instructor'));
    await expect(readSessionMetrics(context(db), session)).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(0);
  });
});

describe('recomendaciones «Cómo mejorar»', () => {
  const output = JSON.stringify({ summary: 'Asistencia del 30 %.', chat_summary: 'Dudas sobre proveedores.', strengths: ['Buena calificación'], difficulties: ['Pocas entregas'], recommendations: ['Dar 5 minutos más a la práctica'] });

  it('genera con el propósito de analítica, guarda el último resultado y no envía nombres al modelo', async () => {
    const { db, upserts } = sources();
    mocks.available.mockResolvedValue(true);
    mocks.generate.mockResolvedValue({ text: output, model: 'modelo-prueba', provider: 'google' });
    const insights = await generateSessionInsights(context(db), session, 'es');
    expect(insights).toMatchObject({ summary: 'Asistencia del 30 %.', recommendations: ['Dar 5 minutos más a la práctica'], locale: 'es' });
    const request = mocks.generate.mock.calls[0][0];
    expect(request).toMatchObject({ purpose: 'reports_analytics_insights', responseAsJson: true });
    expect(request.prompt).not.toMatch(/Beto Díaz|Carla Ruiz/);
    for (const user of [ana, beto, carla, teacher]) expect(request.prompt).not.toContain(user);
    expect(upserts).toEqual([expect.objectContaining({ session_id: session, generated_by: teacher, model: 'modelo-prueba', locale: 'es', insights })]);
  });

  it('aplica la espera entre generaciones, exige actividad y no guarda respuestas inválidas', async () => {
    mocks.available.mockResolvedValue(true);
    const recent = sources({ live_session_metric_insights: { generated_at: new Date(Date.now() - SESSION_INSIGHTS_COOLDOWN_MS / 2).toISOString() } });
    await expect(generateSessionInsights(context(recent.db), session, 'es')).rejects.toMatchObject({ status: 429 });
    expect(mocks.generate).not.toHaveBeenCalled();

    const empty = fakeDb({});
    await expect(generateSessionInsights(context(empty.db), session, 'es')).rejects.toMatchObject({ status: 409 });

    const invalid = sources();
    mocks.generate.mockResolvedValue({ text: '{"summary":"sin recomendaciones"}', model: 'm', provider: 'google' });
    await expect(generateSessionInsights(context(invalid.db), session, 'es')).rejects.toMatchObject({ status: 503 });
    expect(invalid.upserts).toHaveLength(0);
  });
});
