import 'server-only';
import { logger } from '@/lib/utils/logger';
import { incrementCounter } from '@/lib/observability/metrics';
import type { LiveContext } from './server';
import type { StudioState } from './live-studio.contract';

/** Misma ventana que usa el aula para considerar conectado a un miembro. */
const PRESENCE_WINDOW_MS = 90_000;
const QUESTION_LIMIT = 2000;
const ANSWER_LIMIT = 1800;

/** Participantes (no instructores) con latido vigente. */
export function connectedParticipants(state: StudioState, now = Date.now()): number {
  return Math.min(500, state.members.filter(member => !member.instructor && now - Date.parse(member.seen_at) < PRESENCE_WINDOW_MS).length);
}

function skipped(kind: string) {
  // Analítica en segundo plano: nunca bloquea la clase, pero deja rastro operativo.
  incrementCounter('live_metrics_capture_skipped_total', { kind });
  logger.warn('Live metrics capture skipped', { kind });
}

/** Registra asistencia, permanencia y pico de conectados tras una presencia confirmada. */
export async function markStudioAttendance(context: LiveContext, sessionId: string, state: StudioState) {
  try {
    const result = await context.db.rpc('live_studio_mark_attendance', {
      p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_connected: connectedParticipants(state),
    });
    if (result.error) skipped('attendance');
  } catch { skipped('attendance'); }
}

/**
 * Guarda la consulta privada para métricas agregadas y anónimas. Solo se almacena la pregunta
 * (sin la descripción automática de la pantalla) y la longitud de la respuesta, nunca la respuesta.
 */
export async function recordPrivateTutorTurn(
  context: LiveContext, sessionId: string, turn: { question: string; answer: string; practiceId?: string },
) {
  const question = turn.question.trim().slice(0, QUESTION_LIMIT);
  if (!question) return;
  try {
    const result = await context.db.from('live_studio_private_tutor_turns').insert({
      session_id: sessionId, user_id: context.userId, question,
      answer_chars: Math.min(turn.answer.length, ANSWER_LIMIT), practice_id: turn.practiceId ?? null,
    });
    if (result.error) skipped('private_tutor');
  } catch { skipped('private_tutor'); }
}
