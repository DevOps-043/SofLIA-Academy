import { z } from 'zod';

/**
 * Métricas de una sesión In Live para quien la gestiona (instructor asignado o administrador).
 * Todo lo que proviene de la consulta privada con SofLIA llega agregado y sin autor.
 */
const id = z.string().uuid();
const count = z.number().int().min(0);
const percent = z.number().min(0).max(100).nullable();
const term = z.object({ term: z.string().max(60), count }).strict();

export const SESSION_METRICS_LOCALES = ['es', 'en', 'pt'] as const;
export type SessionMetricsLocale = (typeof SESSION_METRICS_LOCALES)[number];

/** Personas distintas necesarias antes de mostrar texto libre anónimo (comentarios, ejemplos, temas). */
export const SESSION_METRICS_ANONYMITY_THRESHOLD = 3;

export const sessionInsightsSchema = z.object({
  summary: z.string().max(800),
  chat_summary: z.string().max(1200),
  strengths: z.array(z.string().max(400)).max(5),
  difficulties: z.array(z.string().max(400)).max(5),
  recommendations: z.array(z.string().max(400)).max(6),
  locale: z.enum(SESSION_METRICS_LOCALES),
  generated_at: z.string().datetime(),
}).strict();
export type SessionInsights = z.infer<typeof sessionInsightsSchema>;

export const sessionInsightsRequestSchema = z.object({ locale: z.enum(SESSION_METRICS_LOCALES).default('es') }).strict();

export const sessionMetricsSchema = z.object({
  generated_at: z.string().datetime(),
  retention_days: z.number().int().min(1).max(90),
  session: z.object({ status: z.enum(['scheduled', 'live', 'ended', 'cancelled']), starts_at: z.string(), duration_minutes: count }).strict(),
  attendance: z.object({
    /** recorded: presencia registrada en el aula; estimated: inferida de la actividad conservada. */
    source: z.enum(['recorded', 'estimated']),
    enrolled: count.nullable(),
    attendees: count,
    rate: percent,
    peak_connected: count.nullable(),
    peak_at: z.string().nullable(),
    average_minutes: z.number().min(0).nullable(),
  }).strict(),
  activities: z.object({
    practices: z.array(z.object({
      id, title: z.string().max(160), mode: z.enum(['individual', 'teams']),
      submitted: count, expected: count, rate: percent,
      missing: z.array(z.object({ id, name: z.string().max(160) }).strict()).max(50), missing_total: count,
    }).strict()).max(20),
    quizzes: z.array(z.object({
      id, title: z.string().max(160).optional(), question_id: id.optional(),
      open_answers: z.array(z.string().max(500)).max(10000).optional(),
      question: z.string().max(300), responses: count, correct_rate: percent,
      options: z.array(z.object({ label: z.string().max(120), count, percent, correct: z.boolean() }).strict()).max(6),
    }).strict()).max(400),
  }).strict(),
  rating: z.object({
    count, average: z.number().min(1).max(5).nullable(), distribution: z.array(count).length(5),
    comments: z.array(z.object({ rating: z.number().int().min(1).max(5), comment: z.string().max(1000), date: z.string().max(10) }).strict()).max(10),
    /** Hay comentarios, pero aún no suficientes calificaciones para mostrarlos sin identificar a nadie. */
    comments_hidden: z.boolean(),
  }).strict(),
  chat: z.object({
    /** full: historial completo capturado; recent: solo los últimos mensajes que conserva el aula. */
    coverage: z.enum(['full', 'recent']),
    messages: count, participant_messages: count, active_participants: count, questions: count,
    top_questions: z.array(z.object({ text: z.string().max(300), count }).strict()).max(5),
    keywords: z.array(term).max(8),
  }).strict(),
  soflia: z.object({
    public: z.object({
      mentions: count, answered: count,
      recent: z.array(z.object({ question: z.string().max(300), answer: z.string().max(400).nullable() }).strict()).max(6),
    }).strict(),
    private: z.object({
      questions: count, askers: count,
      /** Temas y ejemplos solo aparecen con suficientes personas distintas. */
      details_hidden: z.boolean(),
      topics: z.array(term).max(8),
      examples: z.array(z.string().max(220)).max(5),
    }).strict(),
  }).strict(),
  notes: z.object({ created: count, participants: count, from_soflia: count }).strict(),
  insights: sessionInsightsSchema.nullable(),
}).strict();
export type SessionMetrics = z.infer<typeof sessionMetricsSchema>;
