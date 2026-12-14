import 'server-only';
import { checked, liveSession, type LiveContext } from '../server';
import { studioStateSchema } from '../live-studio.contract';
import { audienceMembersSchema } from '../session-audience.contract';
import { sessionInsightsSchema, type SessionMetrics } from '../session-metrics.contract';
import {
  buildSessionMetrics, CHAT_LOG_LIMIT, expectedParticipants, knownParticipantNames, missingSubmitters,
  type SessionMetricsSources,
} from '../session-metrics.aggregate';
import { readLiveCourseOutline } from '../live-course-outline.server';
import { LIVE_NOTE_TAG, LIVE_NOTE_TUTOR_TAG } from '../live-notes.service';
import type { LiveSession } from '../types';

const DEFAULT_RETENTION_DAYS = 30;
const ROW_LIMIT = 5000;
const NAME_LOOKUP_LIMIT = 200;
/** Ventana de apuntes y asistencia: media hora antes y hasta tres horas después de lo previsto. */
const WINDOW_BEFORE_MS = 30 * 60_000;
const WINDOW_AFTER_MS = 3 * 60 * 60_000;

type UserRow = { id: string; display_name: string | null; first_name: string | null; last_name: string | null; username: string | null };

/** Participantes inscritos según la audiencia guardada; null si no se puede consultar. */
async function readEnrolled(context: LiveContext, sessionId: string) {
  const result = await context.db.rpc('live_session_audience_members', {
    p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_query: '', p_offset: 0,
  });
  const members = audienceMembersSchema.safeParse(result.data);
  return result.error || !members.success ? null : members.data.total;
}

/** Solo cuenta apuntes: nunca lee su contenido. */
async function readSessionNotes(context: LiveContext, session: LiveSession): Promise<SessionMetricsSources['notes']> {
  const outline = await readLiveCourseOutline(context.db, session.course_id);
  const lessonIds = outline?.lessons.map(lesson => lesson.id) ?? [];
  if (!lessonIds.length) return [];
  const start = Date.parse(session.starts_at);
  const rows = checked(await context.db.from('user_lesson_notes').select('user_id,note_tags')
    .eq('organization_id', context.orgId)
    .in('lesson_id', lessonIds)
    .contains('note_tags', [LIVE_NOTE_TAG])
    .gte('created_at', new Date(start - WINDOW_BEFORE_MS).toISOString())
    .lte('created_at', new Date(start + session.duration_minutes * 60_000 + WINDOW_AFTER_MS).toISOString())
    .limit(ROW_LIMIT)) as { user_id: string; note_tags: unknown }[] | null;
  return (rows ?? []).map(row => ({
    user_id: row.user_id,
    from_soflia: Array.isArray(row.note_tags) && row.note_tags.includes(LIVE_NOTE_TUTOR_TAG),
  }));
}

/** Lee todas las fuentes conservadas de la sesión. La autorización la hace el llamador. */
export async function loadSessionMetricsSources(context: LiveContext, session: LiveSession): Promise<SessionMetricsSources> {
  const id = session.id;
  const [state, attendance, peak, enrolled, policy, ratings, chat, turns, privateTurns, notes, insights] = await Promise.all([
    context.db.from('live_studio_state').select('state').eq('session_id', id).maybeSingle(),
    context.db.from('live_attendance').select('user_id,present_seconds').eq('session_id', id).limit(ROW_LIMIT),
    context.db.from('live_session_presence_peaks').select('peak_connected,peak_at').eq('session_id', id).maybeSingle(),
    readEnrolled(context, id),
    context.db.from('live_workspace_policies').select('retention_days').eq('organization_id', context.orgId).maybeSingle(),
    context.db.from('live_session_ratings').select('rating,comment,updated_at').eq('session_id', id)
      .order('updated_at', { ascending: false }).limit(ROW_LIMIT),
    context.db.from('live_studio_chat_log').select('message_id,user_id,instructor,question,content,created_at').eq('session_id', id)
      .order('created_at', { ascending: false }).limit(CHAT_LOG_LIMIT),
    context.db.from('live_studio_tutor_turns').select('post_id,user_id,answer').eq('session_id', id).not('answer', 'is', null).limit(500),
    // El autor nunca sale de este servicio: solo se usa para contar personas distintas.
    context.db.from('live_studio_private_tutor_turns').select('user_id,question').eq('session_id', id)
      .order('created_at', { ascending: false }).limit(ROW_LIMIT),
    readSessionNotes(context, session),
    context.db.from('live_session_metric_insights').select('insights').eq('session_id', id).maybeSingle(),
  ]);
  const stateRow = checked(state);
  const parsedState = stateRow ? studioStateSchema.safeParse(stateRow.state) : null;
  const cached = checked(insights);
  const parsedInsights = cached ? sessionInsightsSchema.safeParse(cached.insights) : null;
  return {
    now: new Date(),
    retentionDays: checked(policy)?.retention_days ?? DEFAULT_RETENTION_DAYS,
    session: { status: session.status, starts_at: session.starts_at, duration_minutes: session.duration_minutes, instructor_id: session.instructor_id },
    state: parsedState?.success ? parsedState.data : null,
    enrolled,
    attendance: checked(attendance) ?? [],
    peak: checked(peak),
    ratings: checked(ratings) ?? [],
    chatLog: (checked(chat) ?? []).map(row => ({
      id: row.message_id, user_id: row.user_id, instructor: row.instructor, question: row.question,
      content: row.content, created_at: new Date(row.created_at).toISOString(),
    })),
    tutorTurns: checked(turns) ?? [],
    privateTurns: checked(privateTurns) ?? [],
    notes,
    insights: parsedInsights?.success ? parsedInsights.data : null,
  };
}

/** Nombres de quienes no entregaron; primero los que el aula ya conoce. */
async function resolveMissingNames(context: LiveContext, sources: SessionMetricsSources) {
  const names = knownParticipantNames(sources.state);
  const expected = expectedParticipants(sources).ids;
  const unknown = [...new Set([...missingSubmitters(sources.state, expected).values()].flatMap(users => users.slice(0, 50)))]
    .filter(user => !names.has(user)).slice(0, NAME_LOOKUP_LIMIT);
  if (!unknown.length) return names;
  const rows = checked(await context.db.from('users').select('id,display_name,first_name,last_name,username').in('id', unknown)) as UserRow[] | null;
  for (const row of rows ?? []) {
    const full = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
    names.set(row.id, row.display_name?.trim() || full || row.username?.trim() || 'Participante');
  }
  return names;
}

/** Métricas de una sesión para su instructor asignado o un administrador de la organización. */
export async function readSessionMetrics(context: LiveContext, sessionId: string): Promise<SessionMetrics> {
  const { session } = await liveSession(context, sessionId, true);
  const sources = await loadSessionMetricsSources(context, session);
  return buildSessionMetrics(sources, await resolveMissingNames(context, sources));
}
