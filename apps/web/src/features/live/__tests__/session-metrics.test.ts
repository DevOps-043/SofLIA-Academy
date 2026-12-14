// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { emptyStudioState } from '../live-studio-domain';
import type { StudioState } from '../live-studio.contract';
import { buildSessionMetrics, CHAT_LOG_LIMIT, mergeChat, type MetricsMessage, type SessionMetricsSources } from '../session-metrics.aggregate';
import { sessionMetricsSchema } from '../session-metrics.contract';
import { redactPersonalData, topTerms } from '../session-metrics.text';
import { parseSessionInsightsOutput } from '../services/session-insights/parse';
import { buildSessionInsightsPayload, hasSessionActivity } from '../services/session-insights/payload';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const teacher = id(1), ana = id(2), beto = id(3), carla = id(4), dani = id(5);
const practice = id(20), teamPractice = id(21), quiz = id(30);
const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 15, minute)).toISOString();

function message(user: string, content: string, minute: number, extra: Partial<MetricsMessage> = {}): MetricsMessage {
  return { id: id(100 + minute), user_id: user, instructor: user === teacher, question: false, content, created_at: at(minute), ...extra };
}
function classroom(): StudioState {
  const state = emptyStudioState();
  state.practices = [{ id: practice, title: 'Mapa de riesgos', instructions: 'Identifica tres riesgos' },
    { id: teamPractice, title: 'Caso en equipo', instructions: 'Resuelvan el caso', collaboration: { mode: 'teams', team_size: 3 } }];
  state.submissions = [{ practice_id: practice, user_id: ana, content: 'Entrega', created_at: at(20) }, { practice_id: practice, user_id: beto, content: 'Entrega', created_at: at(21) }];
  state.quizzes = [{ id: quiz, question: '¿Qué es un prompt?', options: ['Una instrucción', 'Un modelo', 'Un dato'], correct: 0 }];
  state.answers = [{ quiz_id: quiz, user_id: ana, answer: 0 }, { quiz_id: quiz, user_id: beto, answer: 1 }, { quiz_id: quiz, user_id: carla, answer: 0 }, { quiz_id: quiz, user_id: dani, answer: 1 }];
  state.members = [{ user_id: carla, name: 'Carla Ruiz', instructor: false, room_id: null, seen_at: at(30) }];
  return state;
}
function sources(overrides: Partial<SessionMetricsSources> = {}): SessionMetricsSources {
  return {
    now: new Date(at(90)), retentionDays: 30,
    session: { status: 'ended', starts_at: at(0), duration_minutes: 60, instructor_id: teacher },
    state: classroom(), enrolled: 8,
    attendance: [{ user_id: ana, present_seconds: 3000 }, { user_id: beto, present_seconds: 1800 }, { user_id: carla, present_seconds: 1200 }, { user_id: dani, present_seconds: 600 }, { user_id: teacher, present_seconds: 3600 }],
    peak: { peak_connected: 4, peak_at: at(15) },
    ratings: [], chatLog: [], tutorTurns: [], privateTurns: [], notes: [], insights: null,
    ...overrides,
  };
}

describe('asistencia y actividades', () => {
  it('separa aciertos y texto libre por pregunta sin enviar respuestas abiertas a la IA', () => {
    const state = classroom();
    state.quizzes = [{ id: quiz, title: 'Repaso', questions: [
      { id: id(31), kind: 'choice', question: '¿Cuál?', options: ['A', 'B'], correct: 0 },
      { id: id(32), kind: 'open', question: '¿Por qué?' },
    ] }];
    state.answers = state.answers.flatMap(row => [
      { ...row, question_id: id(31) }, { ...row, question_id: id(32), answer: 'Texto reservado' },
    ]);
    const metrics = sessionMetricsSchema.parse(buildSessionMetrics(sources({ state })));
    const [choice, open] = metrics.activities.quizzes;
    expect(choice).toMatchObject({ responses: 4, correct_rate: 50 });
    expect(open).toMatchObject({ responses: 4, correct_rate: null, options: [] });
    expect(open.open_answers).toHaveLength(4);
    expect(JSON.stringify(buildSessionInsightsPayload('Repaso', metrics, sources({ state })))).not.toContain('Texto reservado');
  });
  it('usa la presencia registrada sin contar al instructor y calcula tasa, pico y permanencia media', () => {
    const metrics = sessionMetricsSchema.parse(buildSessionMetrics(sources()));
    expect(metrics.attendance).toEqual({ source: 'recorded', enrolled: 8, attendees: 4, rate: 50, peak_connected: 4, peak_at: at(15), average_minutes: 27.5 });
  });
  it('estima la asistencia con la actividad conservada cuando no hay registro de presencia', () => {
    const metrics = buildSessionMetrics(sources({ attendance: [], peak: null, enrolled: null }));
    expect(metrics.attendance).toMatchObject({ source: 'estimated', attendees: 4, rate: null, peak_connected: null, average_minutes: null });
  });
  it('lista por práctica quién no entregó con nombres resueltos y respeta la modalidad en equipos', () => {
    const metrics = buildSessionMetrics(sources(), new Map([[dani, 'Daniel Paz']]));
    const [individual, team] = metrics.activities.practices;
    expect(individual).toMatchObject({ title: 'Mapa de riesgos', mode: 'individual', submitted: 2, expected: 4, rate: 50, missing_total: 2 });
    expect(individual.missing.map(item => item.name).sort()).toEqual(['Daniel Paz', 'Participante']);
    expect(team).toMatchObject({ mode: 'teams', submitted: 0, rate: 0, missing_total: 4 });
  });
  it('calcula respuestas, acierto y distribución por opción de cada quiz', () => {
    const [result] = buildSessionMetrics(sources()).activities.quizzes;
    expect(result).toMatchObject({ responses: 4, correct_rate: 50 });
    expect(result.options).toEqual([
      { label: 'Una instrucción', count: 2, percent: 50, correct: true },
      { label: 'Un modelo', count: 2, percent: 50, correct: false },
      { label: 'Un dato', count: 0, percent: 0, correct: false },
    ]);
  });
});

describe('calificaciones anónimas', () => {
  const rating = (value: number, comment: string | null, minute: number) => ({ rating: value, comment, updated_at: at(minute) });
  it('promedia y distribuye, pero oculta comentarios hasta tener tres calificaciones', () => {
    const few = buildSessionMetrics(sources({ ratings: [rating(5, 'Excelente', 1), rating(3, null, 2)] })).rating;
    expect(few).toMatchObject({ count: 2, average: 4, distribution: [0, 0, 1, 0, 1], comments: [], comments_hidden: true });
    const enough = buildSessionMetrics(sources({ ratings: [rating(5, 'Excelente, escríbeme a ana@empresa.com', 1), rating(3, null, 2), rating(4, 'Más práctica', 3)] })).rating;
    expect(enough.comments_hidden).toBe(false);
    expect(enough.comments.map(item => item.comment)).toEqual(['Más práctica', 'Excelente, escríbeme a [correo]']);
    expect(JSON.stringify(enough)).not.toMatch(/user_id|ana@empresa/);
  });
});

describe('chat y SofLIA', () => {
  it('declara cobertura parcial si el aula llegó a su límite sin historial capturado', () => {
    const state = classroom();
    state.messages = Array.from({ length: 100 }, (_, index) => ({ id: id(500 + index), user_id: ana, author: 'Ana', instructor: false, content: `Mensaje ${index}`, question: false, room_id: null, created_at: at(index % 60) }));
    expect(mergeChat([], state).coverage).toBe('recent');
    expect(mergeChat([message(ana, 'Hola', 1)], state).coverage).toBe('full');
    expect(mergeChat(Array.from({ length: CHAT_LOG_LIMIT }, (_, index) => message(ana, 'x', index % 60, { id: id(9000 + index) })), null).coverage).toBe('recent');
  });
  it('une historial y estado sin duplicar, agrupa preguntas repetidas y separa las menciones a SofLIA', () => {
    const chatLog = [
      message(ana, '¿Cómo evalúo los riesgos del modelo?', 1, { question: true }),
      message(beto, '¿Cómo evalúo los riesgos del modelo?', 2),
      message(carla, 'Los riesgos de privacidad me preocupan', 3),
      message(teacher, 'Buena pregunta, lo vemos ahora', 4),
      message(dani, '@SofLIA ¿qué es un sesgo?', 5),
    ];
    const state = classroom();
    state.messages = [{ ...chatLog[4], author: 'Dani', room_id: null }];
    const metrics = buildSessionMetrics(sources({ chatLog, state, tutorTurns: [{ post_id: chatLog[4].id, user_id: dani, answer: 'Un sesgo es…' }] }));
    expect(metrics.chat).toMatchObject({ coverage: 'full', messages: 5, participant_messages: 4, active_participants: 4, questions: 2 });
    expect(metrics.chat.top_questions[0]).toEqual({ text: '¿Cómo evalúo los riesgos del modelo?', count: 2 });
    expect(metrics.chat.keywords[0]).toEqual({ term: 'riesgos', count: 3 });
    expect(metrics.soflia.public).toEqual({ mentions: 1, answered: 1, recent: [{ question: '¿qué es un sesgo?', answer: 'Un sesgo es…' }] });
  });
  it('nunca entrega autores de consultas privadas y exige tres personas para temas y ejemplos', () => {
    const privateTurns = [
      { user_id: ana, question: '¿Cómo aplico la matriz de riesgos? mi correo es ana@empresa.com' },
      { user_id: ana, question: '¿La matriz de riesgos sirve para proveedores?' },
    ];
    const hidden = buildSessionMetrics(sources({ privateTurns })).soflia.private;
    expect(hidden).toEqual({ questions: 2, askers: 1, details_hidden: true, topics: [], examples: [] });
    const visible = buildSessionMetrics(sources({ privateTurns: [...privateTurns, { user_id: beto, question: 'Explícame la matriz otra vez' }, { user_id: carla, question: 'Llámame al 55 1234 5678 para la matriz' }] }));
    expect(visible.soflia.private).toMatchObject({ questions: 4, askers: 3, details_hidden: false });
    expect(visible.soflia.private.topics[0]).toEqual({ term: 'matriz', count: 4 });
    expect(visible.soflia.private.examples).toContain('¿Cómo aplico la matriz de riesgos? mi correo es [correo]');
    expect(visible.soflia.private.examples).toContain('Llámame al [teléfono] para la matriz');
    const serialized = JSON.stringify(visible.soflia);
    for (const user of [ana, beto, carla]) expect(serialized).not.toContain(user);
  });
  it('cuenta apuntes de la sesión sin contenido y excluye los del instructor', () => {
    const notes = [{ user_id: ana, from_soflia: true }, { user_id: ana, from_soflia: false }, { user_id: beto, from_soflia: true }, { user_id: teacher, from_soflia: false }];
    expect(buildSessionMetrics(sources({ notes })).notes).toEqual({ created: 3, participants: 2, from_soflia: 2 });
  });
});

describe('texto anónimo', () => {
  it('retira correos, enlaces, teléfonos y menciones a personas pero conserva @SofLIA', () => {
    expect(redactPersonalData('Escribe a juan.p@acme.mx o https://x.y/z, @maria y @SofLIA; tel +52 (55) 1234-5678'))
      .toBe('Escribe a [correo] o [enlace] @… y @SofLIA; tel [teléfono]');
  });
  it('cuenta términos una vez por texto, ignora palabras vacías y conserva la forma escrita', () => {
    expect(topTerms(['Prompt prompt prompt', 'el prompt y la evaluación', 'Evaluación final'], 3)).toEqual([{ term: 'evaluación', count: 2 }, { term: 'prompt', count: 2 }]);
  });
});

describe('recomendaciones con IA', () => {
  it('acepta JSON con vallas, recorta campos y rechaza respuestas sin recomendaciones', () => {
    const parsed = parseSessionInsightsOutput('```json\n{"summary":"Buena sesión","chat_summary":"Dudas sobre riesgos","strengths":["Alta asistencia",3],"difficulties":[],"recommendations":["Repasar sesgos"]}\n```');
    expect(parsed).toEqual({ summary: 'Buena sesión', chat_summary: 'Dudas sobre riesgos', strengths: ['Alta asistencia'], difficulties: [], recommendations: ['Repasar sesgos'] });
    expect(parseSessionInsightsOutput('{"summary":"x","recommendations":[]}')).toBeNull();
    expect(parseSessionInsightsOutput('no es json')).toBeNull();
  });
  it('envía al modelo agregados y texto anónimo, nunca nombres ni identificadores', () => {
    const chatLog = [message(ana, 'Mi correo es ana@empresa.com, ¿me ayudas?', 1)];
    const metrics = buildSessionMetrics(sources({ chatLog }), new Map([[dani, 'Daniel Paz']]));
    const payload = JSON.stringify(buildSessionInsightsPayload('Clase IA', metrics, { chatLog, state: classroom() }));
    expect(payload).toContain('[correo]');
    expect(payload).not.toMatch(/Daniel Paz|Carla Ruiz|ana@empresa/);
    for (const user of [ana, beto, carla, dani, teacher]) expect(payload).not.toContain(user);
    expect(hasSessionActivity(metrics)).toBe(true);
    expect(hasSessionActivity(buildSessionMetrics(sources({ state: null, attendance: [], chatLog: [] })))).toBe(false);
  });
});
