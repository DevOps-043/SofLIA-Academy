import 'server-only';
import type { LiveContext } from '../server';
import type { LiveSession } from '../types';
import { LiveError } from '../errors';
import { sessionAdministrationSchema, type SessionAdministration } from '../session-administration.contract';

function requireAdministrator(context: LiveContext) {
  if (!context.isAdmin) throw new LiveError(403, 'Solo un administrador o propietario de esta organización puede editar la sesión.');
}
export function administrationFailure(message: string): never {
  if (message.includes('LIVE_ADMIN_FORBIDDEN')) throw new LiveError(403, 'Tu cuenta ya no puede administrar esta organización.');
  if (message.includes('LIVE_ADMIN_NOT_FOUND')) throw new LiveError(404, 'Sesión no encontrada.');
  if (message.includes('LIVE_ADMIN_CONFLICT')) throw new LiveError(409, 'La sesión cambió. Recarga los datos antes de confirmar de nuevo.');
  if (message.includes('LIVE_ADMIN_INSTRUCTOR')) throw new LiveError(409, 'Elige un instructor activo y habilitado en esta organización.');
  if (message.includes('LIVE_ADMIN_BLOCKED_calendar')) throw new LiveError(409, 'El instructor debe cancelar primero las invitaciones de calendario desde la sesión.');
  if (message.includes('LIVE_ADMIN_BLOCKED_activity')) throw new LiveError(409, 'La sesión ya registra actividad. Requiere revisión antes de editarla.');
  if (message.includes('LIVE_ADMIN_BLOCKED_provider')) throw new LiveError(409, 'Esta edición solo admite sesiones de Video SDK.');
  if (message.includes('LIVE_ADMIN_BLOCKED_state')) throw new LiveError(409, 'Solo se pueden editar sesiones programadas sin iniciar.');
  if (message.includes('LIVE_ADMIN_UNCHANGED')) throw new LiveError(409, 'No hay cambios para guardar.');
  if (/LIVE_ADMIN_(DATE|INPUT)/.test(message)) throw new LiveError(400, 'Revisa el instructor, la fecha futura y la zona horaria.');
  throw new LiveError(503, 'No se pudo guardar la sesión y su auditoría. Recarga para comprobar el resultado.');
}
export async function readSessionAdministration(context: LiveContext, sessionId: string, page: number) {
  requireAdministrator(context);
  const result = await context.db.rpc('live_session_administration', {
    p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_offset: page * 50,
  });
  if (result.error) administrationFailure(result.error.message);
  if (!result.data) throw new LiveError(503, 'No se pudo consultar la administración de la sesión.');
  return result.data as unknown as SessionAdministration;
}
export async function editSessionAdministration(context: LiveContext, sessionId: string, body: unknown) {
  requireAdministrator(context);
  const input = sessionAdministrationSchema.parse(body);
  const result = await context.db.rpc('live_edit_session', {
    p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_expected: input.expected_revision,
    p_action: input.action,
    ...(input.action === 'reassign' ? { p_instructor: input.instructor_id } : { p_starts: input.starts_at, p_zone: input.time_zone }),
  });
  if (result.error) administrationFailure(result.error.message);
  if (!result.data) throw new LiveError(503, 'Recarga para comprobar el resultado de la edición.');
  return { session: result.data };
}
export async function sessionAssignmentNames(context: LiveContext, session: LiveSession) {
  const course = await context.db.from('courses').select('instructor_id').eq('id', session.course_id).maybeSingle();
  if (course.error) throw new LiveError(503, 'No se pudo consultar la asignación del curso.');
  const ids = [...new Set([session.instructor_id, course.data?.instructor_id].filter((id): id is string => !!id))];
  const people = await context.db.from('users').select('id,display_name,first_name').in('id', ids);
  if (people.error) throw new LiveError(503, 'No se pudo consultar la asignación de la sesión.');
  const name = (id: string | null | undefined) => {
    const user = people.data?.find(person => person.id === id);
    return user?.display_name || user?.first_name || 'Sin instructor';
  };
  return { course_instructor_name: name(course.data?.instructor_id), session_instructor_name: name(session.instructor_id) };
}

/** Diagnóstico de autoría sin acceso al aula ni al historial administrativo. */
export async function readSessionAssignment(context: LiveContext, sessionId: string) {
  const { liveSession } = await import('../server');
  const row = await context.db.from('live_sessions').select('id,organization_id,course_id,instructor_id')
    .eq('id', sessionId).eq('organization_id', context.orgId).maybeSingle();
  if (row.error) throw new LiveError(503, 'No se pudo consultar la asignación.');
  if (!row.data) throw new LiveError(404, 'Sesión no encontrada.');
  const course = await context.db.from('courses').select('instructor_id,hybrid_organization_id').eq('id', row.data.course_id).maybeSingle();
  if (course.error) throw new LiveError(503, 'No se pudo consultar la asignación.');
  if (course.data?.hybrid_organization_id && course.data.hybrid_organization_id !== context.orgId) throw new LiveError(404, 'Sesión no encontrada.');
  const courseAuthor = context.canTeach && course.data?.instructor_id === context.userId;
  if (!courseAuthor) await liveSession(context, sessionId);
  return sessionAssignmentNames(context, row.data as LiveSession);
}
