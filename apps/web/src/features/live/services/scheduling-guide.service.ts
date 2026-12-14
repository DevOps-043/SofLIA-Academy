import 'server-only';
import { z } from 'zod';
import type { LiveContext } from '../server';
import { LiveError } from '../errors';
import { courseSchedulingGuideSchema, SCHEDULING_SLOT_TAKEN } from '../scheduling-guide.contract';
import { hybridWorkspaceEnabled } from '../hybrid-publication-config';

export function schedulingFailure(error: { message: string }) {
  if (error.message.includes('HYBRID_SCHEDULING_FORBIDDEN')) return new LiveError(404, 'Curso no disponible en esta organización.');
  if (error.message === SCHEDULING_SLOT_TAKEN) {
    return new LiveError(409, 'Ya hay una sesión de esta plantilla a esa hora. Elige otro horario para la nueva edición.', SCHEDULING_SLOT_TAKEN);
  }
  if (error.message.includes('HYBRID_SCHEDULING_REQUEST_MISMATCH')) return new LiveError(409, 'La solicitud corresponde a otra programación. Actualiza el estado.');
  if (error.message.includes('HYBRID_SCHEDULING_RESERVED')) return new LiveError(409, 'Esta plantilla ya tiene una programación reservada. Actualiza su estado para consultar o reintentar la misma solicitud.');
  if (error.message.includes('HYBRID_SCHEDULING_INVALID')) return new LiveError(400, 'Selecciona una fecha y hora futura.');
  if (error.message.includes('HYBRID_SCHEDULING_UNAVAILABLE')) return new LiveError(409, 'La plantilla o la aprobación cambiaron. Actualiza Talleres híbridos antes de programar.');
  return new LiveError(503, 'No se pudo comprobar la programación. Actualiza el estado antes de reintentar.');
}

export async function readCourseSchedulingGuide(context: LiveContext, courseId: string) {
  if (!context.canTeach) throw new LiveError(403, 'Necesitas el rol de instructor.');
  const id = z.string().uuid().parse(courseId).toLowerCase();
  const { data, error } = await context.db.rpc('live_course_scheduling_guide', {
    p_org: context.orgId, p_actor: context.userId, p_course: id,
  });
  if (error) throw schedulingFailure(error);
  const parsed = courseSchedulingGuideSchema.safeParse(data && typeof data === 'object' && !Array.isArray(data)
    ? { ...data, enabled: hybridWorkspaceEnabled() } : data);
  if (!parsed.success || parsed.data.courseId.toLowerCase() !== id) throw new LiveError(503, 'No se pudo comprobar la programación del curso.');
  return parsed.data;
}
