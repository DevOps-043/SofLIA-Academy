import { mergeChat, type SessionMetricsSources } from '../../session-metrics.aggregate';
import type { SessionMetrics } from '../../session-metrics.contract';
import { clipText, redactPersonalData } from '../../session-metrics.text';

/** Mensajes recientes que acompañan las cifras; suficientes para resumir sin exceder el presupuesto. */
const CONVERSATION_LIMIT = 150;
const MESSAGE_LIMIT = 280;

/**
 * Datos que recibe el modelo: solo agregados, títulos de actividades y texto ya anónimo.
 * Nunca incluye nombres, identificadores ni la lista de quién no entregó.
 */
export function buildSessionInsightsPayload(title: string, metrics: SessionMetrics, sources: Pick<SessionMetricsSources, 'chatLog' | 'state'>) {
  const { messages } = mergeChat(sources.chatLog, sources.state);
  return {
    sesión: { título: clipText(title, 160), estado: metrics.session.status, duraciónMinutos: metrics.session.duration_minutes },
    asistencia: {
      inscritos: metrics.attendance.enrolled, asistentes: metrics.attendance.attendees, porcentaje: metrics.attendance.rate,
      picoConectados: metrics.attendance.peak_connected, minutosPromedio: metrics.attendance.average_minutes,
      fuente: metrics.attendance.source === 'recorded' ? 'presencia registrada' : 'estimada por actividad',
    },
    actividades: {
      prácticas: metrics.activities.practices.map(item => ({
        título: item.title, modalidad: item.mode, entregas: item.submitted, esperadas: item.expected, porcentaje: item.rate,
      })),
      quizzes: metrics.activities.quizzes.map(item => ({
        pregunta: item.question, respuestas: item.responses, porcentajeAcierto: item.correct_rate,
        opciones: item.options.map(option => ({ texto: option.label, porcentaje: option.percent, correcta: option.correct })),
      })),
    },
    calificación: {
      promedio: metrics.rating.average, respuestas: metrics.rating.count, distribuciónDe1a5: metrics.rating.distribution,
      comentarios: metrics.rating.comments.map(item => ({ nota: item.rating, texto: item.comment })),
    },
    chat: {
      cobertura: metrics.chat.coverage === 'full' ? 'completa' : 'solo mensajes recientes',
      mensajes: metrics.chat.messages, participantesActivos: metrics.chat.active_participants, preguntas: metrics.chat.questions,
      preguntasFrecuentes: metrics.chat.top_questions, términos: metrics.chat.keywords,
      conversación: messages.slice(-CONVERSATION_LIMIT).map(message => ({
        rol: message.instructor ? 'instructor' : 'participante',
        texto: clipText(redactPersonalData(message.content), MESSAGE_LIMIT),
      })),
    },
    soflia: {
      menciones: metrics.soflia.public.mentions,
      preguntasPúblicas: metrics.soflia.public.recent.map(item => item.question),
      consultasPrivadas: {
        total: metrics.soflia.private.questions, personas: metrics.soflia.private.askers,
        temas: metrics.soflia.private.topics, ejemplosAnónimos: metrics.soflia.private.examples,
      },
    },
    apuntes: { creados: metrics.notes.created, personas: metrics.notes.participants, desdeSoflia: metrics.notes.from_soflia },
  };
}

/** Indica si hay algo que analizar antes de gastar una llamada al modelo. */
export function hasSessionActivity(metrics: SessionMetrics): boolean {
  return metrics.attendance.attendees > 0 || metrics.chat.messages > 0 || metrics.rating.count > 0 ||
    metrics.soflia.private.questions > 0 || metrics.activities.quizzes.some(item => item.responses > 0) ||
    metrics.activities.practices.some(item => item.submitted > 0);
}
