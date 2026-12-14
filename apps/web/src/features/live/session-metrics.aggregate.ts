import { quizQuestions, hasStudioTutorMention, studioTutorQuestion, type StudioState } from './live-studio.contract';
import {
  SESSION_METRICS_ANONYMITY_THRESHOLD as ANONYMITY,
  type SessionInsights, type SessionMetrics,
} from './session-metrics.contract';
import { clipText, foldText, isQuestionText, redactPersonalData, topTerms } from './session-metrics.text';
import type { LiveSession } from './types';

/**
 * Agregación pura de métricas: recibe filas ya leídas y devuelve solo cifras, nombres de
 * quien no entregó y texto anónimo. Nada de la consulta privada con SofLIA conserva autor.
 */

/** Mensajes que retiene el estado del aula; al alcanzarlos ya se perdieron los anteriores. */
export const STUDIO_RETAINED_MESSAGES = 100;
/** Filas del historial de chat que se leen como máximo. */
export const CHAT_LOG_LIMIT = 5000;
const MISSING_LIMIT = 50;

export type MetricsMessage = {
  id: string; user_id: string; instructor: boolean; question: boolean; content: string; created_at: string;
};
export type SessionMetricsSources = {
  now: Date;
  retentionDays: number;
  session: Pick<LiveSession, 'status' | 'starts_at' | 'duration_minutes' | 'instructor_id'>;
  state: StudioState | null;
  enrolled: number | null;
  attendance: { user_id: string; present_seconds: number }[];
  peak: { peak_connected: number; peak_at: string } | null;
  ratings: { rating: number; comment: string | null; updated_at: string }[];
  chatLog: MetricsMessage[];
  tutorTurns: { post_id: string; user_id: string; answer: string | null }[];
  privateTurns: { user_id: string; question: string }[];
  /** Apuntes «Clase en vivo» del curso en la ventana de la sesión; sin contenido. */
  notes: { user_id: string; from_soflia: boolean }[];
  insights: SessionInsights | null;
};

const percentOf = (part: number, total: number) => total > 0 ? Math.min(100, Math.round(part / total * 1000) / 10) : null;
const messageKey = (message: { id: string; user_id: string }) => `${message.user_id}:${message.id}`;

/** Une el historial capturado con los mensajes que aún retiene el aula, sin duplicados. */
export function mergeChat(log: readonly MetricsMessage[], state: StudioState | null) {
  const merged = new Map<string, MetricsMessage>();
  for (const message of log) merged.set(messageKey(message), message);
  for (const message of state?.messages ?? []) {
    if (!merged.has(messageKey(message))) {
      merged.set(messageKey(message), {
        id: message.id, user_id: message.user_id, instructor: message.instructor,
        question: message.question, content: message.content, created_at: message.created_at,
      });
    }
  }
  const messages = [...merged.values()].sort((left, right) => left.created_at.localeCompare(right.created_at));
  // Sin historial capturado, el aula solo garantiza todo cuando nunca llegó a su límite.
  const full = log.length > 0 ? log.length < CHAT_LOG_LIMIT : (state?.messages.length ?? 0) < STUDIO_RETAINED_MESSAGES;
  return { messages, coverage: full ? 'full' as const : 'recent' as const };
}

/** Quién asistió: presencia registrada o, en sesiones previas al registro, actividad conservada. */
export function expectedParticipants(sources: Pick<SessionMetricsSources, 'attendance' | 'state' | 'chatLog' | 'session'>) {
  const instructor = sources.session.instructor_id;
  const recorded = [...new Set(sources.attendance.map(row => row.user_id))].filter(user => user !== instructor);
  if (recorded.length) return { ids: recorded, source: 'recorded' as const };
  const state = sources.state;
  const seen = new Set<string>([
    ...(state?.members ?? []).filter(member => !member.instructor).map(member => member.user_id),
    ...(state?.messages ?? []).filter(message => !message.instructor).map(message => message.user_id),
    ...(state?.answers ?? []).map(answer => answer.user_id),
    ...(state?.submissions ?? []).map(submission => submission.user_id),
    ...Object.keys(state?.participation ?? {}),
    ...sources.chatLog.filter(message => !message.instructor).map(message => message.user_id),
  ]);
  seen.delete(instructor);
  return { ids: [...seen], source: 'estimated' as const };
}

/** Participantes esperados que no entregaron cada práctica (antes de resolver nombres). */
export function missingSubmitters(state: StudioState | null, expected: readonly string[]) {
  return new Map((state?.practices ?? []).map(practice => {
    const submitted = new Set(state!.submissions.filter(item => item.practice_id === practice.id).map(item => item.user_id));
    return [practice.id, expected.filter(user => !submitted.has(user))] as const;
  }));
}

/** Nombres que el aula ya conoce (presencia, chat, reacciones) para evitar consultas. */
export function knownParticipantNames(state: StudioState | null): Map<string, string> {
  const names = new Map<string, string>();
  for (const item of state?.reaction_events ?? []) names.set(item.user_id, item.author);
  for (const item of state?.messages ?? []) names.set(item.user_id, item.author);
  for (const item of state?.members ?? []) names.set(item.user_id, item.name);
  return names;
}

function summarizeAttendance(sources: SessionMetricsSources, expected: ReturnType<typeof expectedParticipants>): SessionMetrics['attendance'] {
  const recorded = expected.source === 'recorded'
    ? sources.attendance.filter(row => row.user_id !== sources.session.instructor_id) : [];
  const seconds = recorded.reduce((total, row) => total + Math.max(0, row.present_seconds), 0);
  return {
    source: expected.source,
    enrolled: sources.enrolled,
    attendees: expected.ids.length,
    rate: sources.enrolled === null ? null : percentOf(expected.ids.length, sources.enrolled),
    peak_connected: sources.peak?.peak_connected ?? null,
    peak_at: sources.peak?.peak_at ?? null,
    average_minutes: recorded.length ? Math.round(seconds / recorded.length / 6) / 10 : null,
  };
}

function summarizeActivities(state: StudioState | null, expected: readonly string[], names: ReadonlyMap<string, string>): SessionMetrics['activities'] {
  const missing = missingSubmitters(state, expected);
  return {
    practices: (state?.practices ?? []).map(practice => {
      const submitted = new Set(state!.submissions.filter(item => item.practice_id === practice.id).map(item => item.user_id)).size;
      const absent = missing.get(practice.id) ?? [];
      return {
        id: practice.id, title: practice.title, mode: practice.collaboration?.mode ?? 'individual',
        submitted, expected: expected.length, rate: percentOf(submitted, expected.length),
        missing: absent.slice(0, MISSING_LIMIT).map(user => ({ id: user, name: clipText(names.get(user) ?? 'Participante', 160) })),
        missing_total: absent.length,
      };
    }),
    quizzes: (state?.quizzes ?? []).flatMap(quiz => {
      const answers = state!.answers.filter(item => item.quiz_id === quiz.id);
      return quizQuestions(quiz).map(item => {
        const rows = answers.filter(row => row.question_id === ('questions' in quiz ? item.id : undefined));
        const base = {
          id: quiz.id, question: item.question, responses: rows.length,
          ...('questions' in quiz ? { title: quiz.title, question_id: item.id } : {}),
        };
        if (item.kind === 'open') {
          const open_answers = rows.length < ANONYMITY ? [] : rows.flatMap(row =>
            typeof row.answer === 'string' ? [clipText(redactPersonalData(row.answer), 500)] : []);
          return { ...base, correct_rate: null, options: [], open_answers };
        }
        return {
          ...base, correct_rate: percentOf(rows.filter(row => row.answer === item.correct).length, rows.length),
          options: item.options.map((label, index) => {
            const chosen = rows.filter(row => row.answer === index).length;
            return { label, count: chosen, percent: percentOf(chosen, rows.length), correct: index === item.correct };
          }),
        };
      });
    }),
  };
}

function summarizeRatings(ratings: SessionMetricsSources['ratings']): SessionMetrics['rating'] {
  const valid = ratings.filter(item => Number.isInteger(item.rating) && item.rating >= 1 && item.rating <= 5);
  const distribution = [1, 2, 3, 4, 5].map(score => valid.filter(item => item.rating === score).length);
  const average = valid.length ? Math.round(valid.reduce((total, item) => total + item.rating, 0) / valid.length * 100) / 100 : null;
  const withComment = valid.filter(item => item.comment?.trim())
    .sort((left, right) => right.updated_at.localeCompare(left.updated_at));
  const visible = valid.length >= ANONYMITY;
  return {
    count: valid.length, average, distribution,
    comments: visible ? withComment.slice(0, 10).map(item => ({
      rating: item.rating, comment: clipText(redactPersonalData(item.comment!), 1000), date: item.updated_at.slice(0, 10),
    })) : [],
    comments_hidden: !visible && withComment.length > 0,
  };
}

function summarizeChat(messages: readonly MetricsMessage[], coverage: 'full' | 'recent'): SessionMetrics['chat'] {
  const participants = messages.filter(message => !message.instructor);
  const conversation = participants.filter(message => !hasStudioTutorMention(message.content));
  const questions = conversation.filter(message => message.question || isQuestionText(message.content));
  const groups = new Map<string, { text: string; count: number; last: string }>();
  for (const question of questions) {
    const key = foldText(question.content);
    if (!key) continue;
    const group = groups.get(key);
    const newer = !group || question.created_at >= group.last;
    groups.set(key, { text: newer ? question.content : group.text, count: (group?.count ?? 0) + 1, last: newer ? question.created_at : group.last });
  }
  return {
    coverage,
    messages: messages.length,
    participant_messages: participants.length,
    active_participants: new Set(participants.map(message => message.user_id)).size,
    questions: questions.length,
    top_questions: [...groups.values()].sort((left, right) => right.count - left.count || right.last.localeCompare(left.last))
      .slice(0, 5).map(group => ({ text: clipText(redactPersonalData(group.text), 300), count: group.count })),
    keywords: topTerms(conversation.map(message => message.content), 8),
  };
}

function summarizeSoflia(messages: readonly MetricsMessage[], sources: SessionMetricsSources): SessionMetrics['soflia'] {
  const answers = new Map(sources.tutorTurns.filter(turn => turn.answer).map(turn => [messageKey({ id: turn.post_id, user_id: turn.user_id }), turn.answer!]));
  const mentions = messages.filter(message => hasStudioTutorMention(message.content));
  const askers = new Set(sources.privateTurns.map(turn => turn.user_id)).size;
  const anonymous = askers >= ANONYMITY;
  const questions = sources.privateTurns.map(turn => turn.question);
  const examples: string[] = [];
  const seen = new Set<string>();
  // Las más recientes primero: el servidor las entrega ordenadas por fecha descendente.
  for (const question of anonymous ? questions : []) {
    const key = foldText(question);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    examples.push(clipText(redactPersonalData(question), 220));
    if (examples.length === 5) break;
  }
  return {
    public: {
      mentions: mentions.length,
      answered: mentions.filter(message => answers.has(messageKey(message))).length,
      recent: mentions.slice(-6).reverse().map(message => ({
        question: clipText(redactPersonalData(studioTutorQuestion(message.content)) || message.content, 300),
        answer: answers.has(messageKey(message)) ? clipText(answers.get(messageKey(message))!, 400) : null,
      })),
    },
    private: {
      questions: questions.length, askers,
      details_hidden: !anonymous && questions.length > 0,
      topics: anonymous ? topTerms(questions, 8) : [],
      examples,
    },
  };
}

function summarizeNotes(notes: SessionMetricsSources['notes'], instructor: string): SessionMetrics['notes'] {
  const learners = notes.filter(note => note.user_id !== instructor);
  return {
    created: learners.length,
    participants: new Set(learners.map(note => note.user_id)).size,
    from_soflia: learners.filter(note => note.from_soflia).length,
  };
}

/** Construye el informe completo. `names` resuelve a quienes no entregaron. */
export function buildSessionMetrics(sources: SessionMetricsSources, names: ReadonlyMap<string, string> = new Map()): SessionMetrics {
  const expected = expectedParticipants(sources);
  const chat = mergeChat(sources.chatLog, sources.state);
  return {
    generated_at: sources.now.toISOString(),
    retention_days: sources.retentionDays,
    session: { status: sources.session.status, starts_at: sources.session.starts_at, duration_minutes: sources.session.duration_minutes },
    attendance: summarizeAttendance(sources, expected),
    activities: summarizeActivities(sources.state, expected.ids, names),
    rating: summarizeRatings(sources.ratings),
    chat: summarizeChat(chat.messages, chat.coverage),
    soflia: summarizeSoflia(chat.messages, sources),
    notes: summarizeNotes(sources.notes, sources.session.instructor_id),
    insights: sources.insights,
  };
}
