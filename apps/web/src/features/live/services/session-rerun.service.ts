import 'server-only';
import { z } from 'zod';
import { liveActorContext, type LiveContext } from '../server';
import { checked, LiveError } from '../errors';
import { LIVE_SESSION_COLUMNS } from '../columns';
import { scheduleHybridTemplate } from '../hybrid-publications.server';
import { rerunRequestSchema, type RerunOptions } from '../session-rerun.contract';
import type { LiveSession } from '../types';
import { scheduleSession } from './schedule.service';
import { readCourseSchedulingGuide } from './scheduling-guide.service';
import { sessionAssignmentNames } from './session-administration.service';
import { applyRerunAudience } from './session-rerun-audience.service';
import { logger } from '@/lib/utils/logger';

export const RERUN_TEMPLATE_UNAVAILABLE = 'LIVE_RERUN_TEMPLATE_UNAVAILABLE';
const EDITIONS_LIMIT = 50;

/**
 * Sesión de origen. La ve quien puede programar o gestionar: administrador, instructor de la
 * sesión o autor del curso; a cualquier otro se le responde 404 para no revelarla.
 */
async function readSource(context: LiveContext, sessionId: string) {
  if (!context.canTeach) throw new LiveError(403, 'Necesitas el rol de instructor');
  const id = z.string().uuid().parse(sessionId);
  const session = checked(await context.db.from('live_sessions')
    .select(LIVE_SESSION_COLUMNS).eq('id', id).eq('organization_id', context.orgId).maybeSingle()) as LiveSession | null;
  if (!session) throw new LiveError(404, 'Sesión no encontrada');
  const course = checked(await context.db.from('courses')
    .select('id,instructor_id,hybrid_organization_id').eq('id', session.course_id).maybeSingle());
  if (!course) throw new LiveError(404, 'Sesión no encontrada');
  const isAuthor = !!course.instructor_id && course.instructor_id === context.userId;
  if (!context.isAdmin && !isAuthor && session.instructor_id !== context.userId) throw new LiveError(404, 'Sesión no encontrada');
  const link = checked(await context.db.from('hybrid_publication_live_sessions')
    .select('template_id,publication_id').eq('session_id', session.id).maybeSingle());
  return { session, course, isAuthor, link, hybrid: !!link || !!course.hybrid_organization_id };
}

type Source = Awaited<ReturnType<typeof readSource>>;

/**
 * Identidad con la que se programa. El autor programa como sí mismo; un administrador lo hace en
 * nombre del autor, que queda como instructor. Las reglas de la base de datos (solicitante = autor
 * = instructor) se mantienen; liveActorContext revalida que el autor siga activo y habilitado.
 */
async function schedulingContext(context: LiveContext, source: Source) {
  if (source.isAuthor) return context;
  if (!context.isAdmin) throw new LiveError(403, 'Solo el autor del curso o un administrador pueden reprogramar esta sesión.');
  if (!source.course.instructor_id) throw new LiveError(409, 'El curso no tiene autor asignado. Asígnalo antes de reprogramar.');
  const author = await liveActorContext(source.course.instructor_id, context.orgId).catch(() => null);
  if (!author?.canTeach) throw new LiveError(409, 'El autor del curso ya no es instructor activo de la organización. Asigna otro autor antes de reprogramar.');
  return author;
}

/** Plantilla aprobada vigente equivalente a la de la sesión, o null si ya no está disponible. */
async function currentTemplate(context: LiveContext, source: Source) {
  if (!source.link) return null;
  const guide = await readCourseSchedulingGuide(context, source.session.course_id).catch(() => null);
  if (guide?.kind !== 'hybrid' || !guide.publicationId) return null;
  const template = guide.templates.find(item => item.id === source.link?.template_id);
  return template ? { publicationId: guide.publicationId, templateId: template.id, title: template.title, minutes: template.minutes } : null;
}

async function audienceTotals(context: LiveContext, sessionId: string) {
  const result = await context.db.rpc('live_session_audience_members', {
    p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_query: '', p_offset: 0,
  });
  const totals = z.object({ course_total: z.number().int(), organization_total: z.number().int() }).passthrough().safeParse(result.data);
  return totals.success ? { course: totals.data.course_total, organization: totals.data.organization_total } : null;
}

async function previousEditions(context: LiveContext, sessionId: string) {
  const reruns = await context.db.from('live_session_reruns').select('session_id')
    .eq('source_session_id', sessionId).limit(EDITIONS_LIMIT);
  const ids = (reruns.data ?? []).map(row => row.session_id);
  if (reruns.error || !ids.length) return [];
  const sessions = await context.db.from('live_sessions').select('id,starts_at,status').in('id', ids);
  return (sessions.data ?? []).sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
}

export async function readRerunOptions(context: LiveContext, sessionId: string): Promise<RerunOptions> {
  const source = await readSource(context, sessionId);
  const { session } = source;
  const allowed = source.isAuthor || context.isAdmin;
  const template = source.hybrid && allowed ? await currentTemplate(context, source) : null;
  const audience = checked(await context.db.from('live_session_audiences')
    .select('mode,user_ids,team_ids').eq('session_id', session.id).maybeSingle());
  const [names, totals, editions] = await Promise.all([
    sessionAssignmentNames(context, session), audienceTotals(context, session.id), previousEditions(context, session.id),
  ]);
  const reason = !allowed ? 'forbidden' : source.hybrid && !template ? 'template_unavailable' : null;
  return {
    kind: source.hybrid ? 'hybrid' : 'standard',
    canRerun: reason === null,
    reason,
    delegated: !source.isAuthor,
    instructorName: names.course_instructor_name,
    titleEditable: !source.hybrid,
    source: {
      title: template?.title ?? session.title,
      duration_minutes: template?.minutes ?? session.duration_minutes,
      session_type: session.session_type ?? 'meeting',
    },
    audience: audience && { mode: audience.mode, users: audience.user_ids.length, teams: audience.team_ids.length },
    totals,
    editions,
  };
}

async function readSession(context: LiveContext, id: string) {
  return checked(await context.db.from('live_sessions').select(LIVE_SESSION_COLUMNS).eq('id', id).single()) as LiveSession;
}

/**
 * Crea una sesión nueva con la configuración de otra y una fecha nueva (una por solicitud).
 * Devuelve además la identidad con la que se programó, que es la que debe enviar los avisos.
 */
export async function rerunSession(context: LiveContext, sessionId: string, body: unknown, options: { calendar: boolean }) {
  const input = rerunRequestSchema.parse(body);
  const source = await readSource(context, sessionId);
  const scheduler = await schedulingContext(context, source);
  const delegated = scheduler !== context;
  if (options.calendar && delegated) {
    throw new LiveError(400, 'Las invitaciones de calendario solo las envía el instructor desde su propia cuenta.');
  }

  let session: LiveSession;
  if (source.hybrid) {
    const template = await currentTemplate(scheduler, source);
    if (!template) throw new LiveError(409, 'La plantilla de esta sesión ya no está en la revisión aprobada vigente. Prográmala desde Talleres híbridos.', RERUN_TEMPLATE_UNAVAILABLE);
    const scheduled = await scheduleHybridTemplate(scheduler, {
      publicationId: template.publicationId, templateId: template.templateId,
      requestId: input.request_id, startsAt: input.starts_at, title: input.title ?? source.session.title,
    });
    session = 'linkedSessionId' in scheduled ? await readSession(context, scheduled.linkedSessionId) : scheduled.session;
  } else {
    session = (await scheduleSession(scheduler, {
      request_id: input.request_id, course_id: source.session.course_id,
      title: input.title ?? source.session.title, description: source.session.description ?? '',
      starts_at: input.starts_at, duration_minutes: source.session.duration_minutes,
      session_type: source.session.session_type ?? 'meeting',
    })).session;
  }

  const recorded = await context.db.rpc('live_record_session_rerun', {
    p_org: context.orgId, p_actor: context.userId, p_source: source.session.id, p_session: session.id,
  });
  if (recorded.error) logger.error('No se registró la reprogramación de la sesión', { sourceId: source.session.id, sessionId: session.id });
  const audience = await applyRerunAudience(context, source.session.id, session.id, input.audience);
  return { result: { session, ...audience }, scheduler, delegated };
}
