import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import es from '../../../../public/locales/es/instructor.json';
import { LiveSessionDetails } from '../LiveSessionDetails';
import { SessionMetricsPanel } from '../session-management';
import { sessionMetricsSchema, type SessionMetrics } from '../session-metrics.contract';

vi.mock('../recordings/RecordingPanel', () => ({ RecordingPanel: () => null }));
// Resuelve claves de es.json e interpola {{valor}} como i18next.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => {
  const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], es) || key;
  return typeof value === 'string' ? value.replace(/\{\{(\w+)\}\}/g, (match, name: string) => options?.[name] === undefined ? match : String(options[name])) : value;
}, i18n: { language: 'es' } }) }));

const id = (n: number) => `51000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const endpoint = `/api/qa/live/${id(9)}`;
const metrics: SessionMetrics = sessionMetricsSchema.parse({
  generated_at: '2026-12-14T17:00:00.000Z', retention_days: 30,
  session: { status: 'ended', starts_at: '2026-12-14T15:00:00.000Z', duration_minutes: 60 },
  attendance: { source: 'recorded', enrolled: 20, attendees: 12, rate: 60, peak_connected: 11, peak_at: '2026-12-14T15:20:00.000Z', average_minutes: 42.5 },
  activities: {
    practices: [{ id: id(20), title: 'Mapa de riesgos', mode: 'individual', submitted: 9, expected: 12, rate: 75, missing: [{ id: id(21), name: 'Daniel Paz' }], missing_total: 3 }],
    quizzes: [{ id: id(30), question: '¿Qué es un prompt?', responses: 10, correct_rate: 40, options: [
      { label: 'Una instrucción', count: 4, percent: 40, correct: true }, { label: 'Un modelo', count: 6, percent: 60, correct: false }] }],
  },
  rating: { count: 2, average: 4.5, distribution: [0, 0, 0, 1, 1], comments: [], comments_hidden: true },
  chat: { coverage: 'recent', messages: 100, participant_messages: 80, active_participants: 9, questions: 7,
    top_questions: [{ text: '¿Aplica a proveedores?', count: 3 }], keywords: [{ term: 'riesgos', count: 5 }] },
  soflia: {
    public: { mentions: 2, answered: 1, recent: [{ question: '¿Qué es un sesgo?', answer: 'Un sesgo es una desviación sistemática.' }] },
    private: { questions: 4, askers: 2, details_hidden: true, topics: [], examples: [] },
  },
  notes: { created: 6, participants: 4, from_soflia: 2 },
  insights: null,
});
const insights = { summary: 'Sesión con 60 % de asistencia.', chat_summary: 'Se discutió el alcance para proveedores.', strengths: ['Buena calificación'],
  difficulties: ['El quiz tuvo 40 % de acierto'], recommendations: ['Repasar la definición de prompt al inicio'], locale: 'es', generated_at: '2026-12-14T17:05:00.000Z' };
let insightsFailure = false;
const api = vi.fn(async (url: unknown, init?: RequestInit) => {
  const path = String(url);
  if (path.endsWith('/metrics/insights')) return insightsFailure
    ? { ok: false, json: async () => ({ error: 'Alcanzaste el límite de recomendaciones. Intenta de nuevo en unos minutos.' }) }
    : { ok: true, json: async () => ({ insights }) };
  if (path.endsWith('/metrics')) return { ok: true, json: async () => metrics };
  void init;
  return { ok: false, json: async () => ({ error: 'Ruta inesperada' }) };
});
beforeEach(() => { insightsFailure = false; vi.clearAllMocks(); vi.stubGlobal('fetch', api); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const panel = () => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, errorRetryCount: 0 }}><SessionMetricsPanel endpoint={endpoint} /></SWRConfig>);

it('no calcula métricas hasta abrir la sección y entonces muestra cada bloque', async () => {
  panel();
  expect(screen.getByRole('heading', { name: es.sessionMetrics.title })).toBeInTheDocument();
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: es.sessionMetrics.show }));
  const attendance = await screen.findByRole('region', { name: es.sessionMetrics.attendance.title });
  expect(api).toHaveBeenCalledWith(`${endpoint}/metrics`, expect.anything());
  expect(within(attendance).getByText('12')).toBeInTheDocument();
  expect(within(attendance).getByText('de 20 inscritos')).toBeInTheDocument();
  expect(within(attendance).getByText('60%')).toBeInTheDocument();
  expect(within(attendance).getByText('42.5 min')).toBeInTheDocument();

  const practices = screen.getByRole('region', { name: es.sessionMetrics.practices.title });
  expect(within(practices).getByText('Mapa de riesgos')).toBeInTheDocument();
  expect(within(practices).getByText('9 de 12 · 75%')).toBeInTheDocument();
  expect(within(practices).getByText('Sin entrega (3)')).toBeInTheDocument();
  expect(within(practices).getByText('Daniel Paz')).toBeInTheDocument();
  expect(within(practices).getByText('y 2 más')).toBeInTheDocument();

  const quizzes = screen.getByRole('region', { name: es.sessionMetrics.quizzes.title });
  expect(within(quizzes).getByText('Una instrucción (correcta)')).toBeInTheDocument();
  expect(within(quizzes).getByText('6 · 60%')).toBeInTheDocument();

  const rating = screen.getByRole('region', { name: es.sessionMetrics.rating.title });
  expect(within(rating).getByText('4.5 / 5')).toBeInTheDocument();
  expect(within(rating).getByText(es.sessionMetrics.rating.commentsHidden)).toBeInTheDocument();

  const chat = screen.getByRole('region', { name: es.sessionMetrics.chat.title });
  expect(within(chat).getByText(es.sessionMetrics.chat.coverageRecent)).toBeInTheDocument();
  expect(within(chat).getByText('¿Aplica a proveedores?')).toBeInTheDocument();
  expect(within(chat).getByText(es.sessionMetrics.chat.summaryHint)).toBeInTheDocument();

  const soflia = screen.getByRole('region', { name: es.sessionMetrics.soflia.title });
  expect(within(soflia).getByText(es.sessionMetrics.soflia.privacy)).toBeInTheDocument();
  expect(within(soflia).getByText(es.sessionMetrics.soflia.hidden)).toBeInTheDocument();
  expect(within(soflia).getByText('Un sesgo es una desviación sistemática.')).toBeInTheDocument();

  expect(within(screen.getByRole('region', { name: es.sessionMetrics.notes.title })).getByText('6')).toBeInTheDocument();
  expect(screen.getByText(/se conserva 30 días/)).toBeInTheDocument();
});

it('genera recomendaciones bajo demanda y muestra el resumen del chat', async () => {
  panel();
  fireEvent.click(screen.getByRole('button', { name: es.sessionMetrics.show }));
  fireEvent.click(await screen.findByRole('button', { name: es.sessionMetrics.insights.generate }));
  expect(await screen.findByText('Repasar la definición de prompt al inicio')).toBeInTheDocument();
  const post = api.mock.calls.find(([url]) => String(url).endsWith('/metrics/insights'));
  expect(post?.[1]?.method).toBe('POST');
  expect(JSON.parse(String(post?.[1]?.body))).toEqual({ locale: 'es' });
  expect(screen.getByText('Se discutió el alcance para proveedores.')).toBeInTheDocument();
  expect(screen.getByText('El quiz tuvo 40 % de acierto')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: es.sessionMetrics.insights.regenerate })).toBeEnabled();
});

it('muestra el límite de generación sin perder las métricas', async () => {
  insightsFailure = true;
  panel();
  fireEvent.click(screen.getByRole('button', { name: es.sessionMetrics.show }));
  fireEvent.click(await screen.findByRole('button', { name: es.sessionMetrics.insights.generate }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Alcanzaste el límite de recomendaciones');
  expect(screen.getByRole('region', { name: es.sessionMetrics.attendance.title })).toBeInTheDocument();
});

it('solo aparece para quien gestiona la sesión', async () => {
  const session = { id: id(9), organization_id: 'org', course_id: 'curso', instructor_id: id(4), title: 'Taller QA', description: '', starts_at: '2026-12-10T14:43:00Z', duration_minutes: 90, status: 'ended', created_at: '2026-12-10T00:00:00Z', zoom_meeting_id: null };
  const details = (payload: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async (url: unknown) => ({ ok: true, json: async () => {
    const path = String(url);
    if (path.includes('/audience/members')) return { total: 0, matching: 0, members: [], has_more: false, course_total: 0, organization_total: 0 };
    if (path.includes('/audience')) return { mode: 'course', revision: 0, closed: true, user_ids: [], team_ids: [], users: [], teams: [], selected_users: [], selected_teams: [], has_more: false };
    if (path.includes('/rerun')) return { allowed: false };
    return { session, hub_url: 'soflia://learning-session', ...payload };
  } })));
  details({ canManage: true, canJoin: true, isAdmin: false, isInstructor: true });
  const view = render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><LiveSessionDetails orgSlug="qa" sessionId={session.id} instructor /></SWRConfig>);
  expect(await screen.findByRole('heading', { name: es.sessionMetrics.title })).toBeInTheDocument();
  view.unmount();
  details({ canManage: false, canJoin: true, isAdmin: false, isInstructor: false });
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><LiveSessionDetails orgSlug="qa" sessionId={session.id} /></SWRConfig>);
  expect(await screen.findByRole('heading', { name: 'Taller QA' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: es.sessionMetrics.title })).not.toBeInTheDocument();
});
