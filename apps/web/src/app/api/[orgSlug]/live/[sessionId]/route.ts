import { sessionAssignmentNames } from '@/features/live/services/session-administration.service';
import { NextRequest } from "next/server";
import {
  handleLive,
  json,
  LiveError,
  liveContext,
  liveSession,
  canAttendLiveSession,
  checked,
} from "@/features/live/server";
import { buildHubSessionLink } from "@/features/live/hub-link";
import { readPreparationDelivery } from '@/features/live/preparation-delivery.server';
import { changeSessionStatus, sessionStatusBodySchema } from "@/features/live/services/lifecycle.service";
import { cancelSessionInvitations } from "@/features/instructor/session-delivery.server";
import { attachSessionCourseMedia } from "@/features/live/services/course-media.service";
type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };
export async function GET(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const context = await liveContext(orgSlug);
    const instructorView = request.nextUrl.searchParams.get("scope") === "mine";
    const administrativeView = instructorView && context.isAdmin;
    const { session, canManage } = await liveSession(context, sessionId, administrativeView);
    if (instructorView && session.instructor_id !== context.userId && !context.isAdmin) {
      throw new LiveError(404, "Sesión no encontrada");
    }
    const canJoin = canManage || !administrativeView || await canAttendLiveSession(context, sessionId);
    const course = (canManage || context.isAdmin) && session.status === 'ended' ? checked(await context.db.from('courses')
      .select('instructor_id,is_active,hybrid_organization_id,hybrid_activated_at').eq('id', session.course_id).maybeSingle()) : null;
    const payload = {
      session: { ...await attachSessionCourseMedia(context, session), ...await sessionAssignmentNames(context, session) }, canManage, canJoin, isAdmin: context.isAdmin, isInstructor: canManage,
      canRepeat: Boolean(context.canTeach && course?.instructor_id === context.userId && course.is_active &&
        (!course.hybrid_organization_id || (course.hybrid_organization_id === context.orgId && course.hybrid_activated_at))),
      hub_url: buildHubSessionLink(orgSlug, session.id),
      ...(canManage ? { preparation_delivery: await readPreparationDelivery(context, session, canManage) } : {}),
    };
    // El acuse puede esperar a persistencia; no entregar permisos de una lectura anterior.
    const fresh = await liveContext(orgSlug);
    const finalAccess = await liveSession(fresh, sessionId, administrativeView);
    if (fresh.userId !== context.userId || fresh.isAdmin !== context.isAdmin || finalAccess.canManage !== canManage ||
        administrativeView && !canManage && canJoin !== await canAttendLiveSession(fresh, sessionId)) {
      throw new LiveError(403, 'Los permisos de la sesión cambiaron');
    }
    return json(payload);
  });
}
export async function PATCH(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const context = await liveContext(orgSlug);
    const { session } = await liveSession(context, sessionId, true);
    const parsed = sessionStatusBodySchema.safeParse(await request.json());
    if (!parsed.success) throw parsed.error;
    const result = await changeSessionStatus(context, session, parsed.data);
    if (result.session.status === "cancelled") {
      try {
        await cancelSessionInvitations(context, result.session);
      } catch {
        return json({ ...result, deliveryError: "La sesión se canceló en SofLIA. La invitación del calendario requiere un reintento." });
      }
    }
    return json(result);
  });
}
