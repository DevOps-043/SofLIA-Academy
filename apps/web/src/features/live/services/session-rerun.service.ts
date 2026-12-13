import 'server-only';
import { z } from 'zod';
import type { LiveContext } from '../server';
import { checked, LiveError } from '../errors';
import { rerunRequestSchema, type RerunOptions } from '../session-rerun.contract';
import { scheduleSession } from './schedule.service';
import { readCourseSchedulingGuide } from './scheduling-guide.service';
import { logger } from '@/lib/utils/logger';

export const RERUN_HYBRID = 'LIVE_RERUN_HYBRID';
const NOT_AUTHOR = 'Solo el autor del curso puede programar nuevas ediciones de esta sesión.';

type AudienceOutcome = { audience: 'copied' | 'default' | 'failed'; dropped: number };

/**
 * Sesión de origen visible para quien puede programar: administrador, instructor de la sesión
 * o autor del curso. A cualquier otro se le responde 404 para no revelar la sesión.
 */
async function readSource(context: LiveContext, sessionId: string) {
  if (!context.canTeach) throw new LiveError(403, 'Necesitas el rol de instructor');
  const id = z.string().uuid().parse(sessionId);
  const session = checked(await context.db.from('live_sessions')
    .select('id,organization_id,course_id,instructor_id,title,description,duration_minutes,session_type')
    .eq('id', id).eq('organization_id', context.orgId).maybeSingle());
  if (!session) throw new LiveError(404, 'Sesión no encontrada');
  const course = checked(await context.db.from('courses')
    .select('id,instructor_id,hybrid_organization_id').eq('id', session.course_id).maybeSingle());
  if (!course) throw new LiveError(404, 'Sesión no encontrada');
  const isAuthor = course.instructor_id === context.userId;
  if (!context.isAdmin && !isAuthor && session.instructor_id !== context.userId) throw new LiveError(404, 'Sesión no encontrada');
  const link = checked(await context.db.from('hybrid_publication_live_sessions')
    .select('template_id,publication_id').eq('session_id', session.id).maybeSingle());
  return { session, isAuthor, link, hybrid: !!link || !!course.hybrid_organization_id };
}

/** Enlace a la plantilla vigente: una revisión aprobada posterior sustituye a la del vínculo. */
async function hybridHref(context: LiveContext, orgSlug: string, courseId: string, link: { template_id: string; publication_id: string } | null) {
  let publication = link?.publication_id;
  try {
    const guide = await readCourseSchedulingGuide(context, courseId);
    if (guide.kind === 'hybrid' && guide.publicationId) publication = guide.publicationId;
  } catch (cause) {
    logger.warn('No se pudo consultar la guía híbrida para una nueva edición', { courseId, cause: cause instanceof Error ? cause.name : 'unknown' });
  }
  const base = `/${orgSlug}/instructor/hybrid`;
  if (!publication) return base;
  return `${base}?publication=${publication}${link ? `#template-${link.template_id}` : ''}`;
}

export async function readRerunOptions(context: LiveContext, orgSlug: string, sessionId: string): Promise<RerunOptions> {
  const { session, isAuthor, link, hybrid } = await readSource(context, sessionId);
  if (hybrid) return { kind: 'hybrid', href: await hybridHref(context, orgSlug, session.course_id, link) };
  const audience = checked(await context.db.from('live_session_audiences')
    .select('mode,user_ids,team_ids').eq('session_id', session.id).maybeSingle());
  return {
    kind: 'standard',
    canRerun: isAuthor,
    source: {
      title: session.title,
      description: session.description ?? '',
      duration_minutes: session.duration_minutes,
      session_type: session.session_type ?? 'meeting',
    },
    audience: audience && { mode: audience.mode, users: audience.user_ids.length, teams: audience.team_ids.length },
  };
}

/**
 * Copia el acceso personalizado a la nueva sesión. Descarta usuarios inactivos o bloqueados y
 * equipos eliminados, que harían fallar el guardado. Es idempotente: si la sesión nueva ya tiene
 * acceso (reintento de la misma solicitud) no lo vuelve a escribir.
 */
async function copySessionAudience(context: LiveContext, sourceId: string, targetId: string): Promise<AudienceOutcome> {
  const source = await context.db.from('live_session_audiences').select('mode,user_ids,team_ids').eq('session_id', sourceId).maybeSingle();
  if (source.error) return { audience: 'failed', dropped: 0 };
  if (!source.data || source.data.mode === 'course') return { audience: 'default', dropped: 0 };
  const existing = await context.db.from('live_session_audiences').select('revision').eq('session_id', targetId).maybeSingle();
  if (existing.error) return { audience: 'failed', dropped: 0 };
  if (existing.data) return { audience: 'copied', dropped: 0 };

  const { mode, user_ids: userIds, team_ids: teamIds } = source.data;
  let users: string[] = [];
  let teams: string[] = [];
  if (userIds.length) {
    const members = await context.db.from('organization_users').select('user_id')
      .eq('organization_id', context.orgId).eq('status', 'active').in('user_id', userIds);
    const accounts = await context.db.from('users').select('id,is_banned').in('id', userIds);
    if (members.error || accounts.error) return { audience: 'failed', dropped: 0 };
    const active = new Set((members.data ?? []).map(row => row.user_id));
    const allowed = new Set((accounts.data ?? []).filter(row => row.is_banned !== true).map(row => row.id));
    users = userIds.filter(id => active.has(id) && allowed.has(id));
  }
  if (teamIds.length) {
    const nodes = await context.db.from('organization_nodes').select('id')
      .eq('organization_id', context.orgId).eq('type', 'team').in('id', teamIds);
    if (nodes.error) return { audience: 'failed', dropped: 0 };
    const existingTeams = new Set((nodes.data ?? []).map(row => row.id));
    teams = teamIds.filter(id => existingTeams.has(id));
  }

  const saved = await context.db.rpc('live_save_session_audience', {
    p_org: context.orgId, p_user: context.userId, p_session: targetId, p_revision: 0, p_mode: mode,
    p_users: [...users].sort(), p_teams: [...teams].sort(),
  });
  if (saved.error) {
    logger.warn('No se copió el acceso de la sesión a la nueva edición', { sourceId, targetId, reason: saved.error.message });
    return { audience: 'failed', dropped: 0 };
  }
  return { audience: 'copied', dropped: userIds.length - users.length + teamIds.length - teams.length };
}

/** Crea una nueva sesión con la configuración de otra y una fecha nueva. */
export async function rerunSession(context: LiveContext, sessionId: string, body: unknown) {
  const input = rerunRequestSchema.parse(body);
  const { session, isAuthor, hybrid } = await readSource(context, sessionId);
  if (hybrid) throw new LiveError(409, 'Programa la nueva edición desde la plantilla aprobada en Talleres híbridos.', RERUN_HYBRID);
  if (!isAuthor) throw new LiveError(403, NOT_AUTHOR);
  const result = await scheduleSession(context, {
    request_id: input.request_id,
    course_id: session.course_id,
    title: input.title ?? session.title,
    description: session.description ?? '',
    starts_at: input.starts_at,
    duration_minutes: session.duration_minutes,
    session_type: session.session_type ?? 'meeting',
  });
  const audience: AudienceOutcome = input.copy_audience
    ? await copySessionAudience(context, session.id, result.session.id)
    : { audience: 'default', dropped: 0 };
  return { ...result, ...audience };
}
