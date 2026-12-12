import { calendarProvider } from "@/features/instructor/calendar-auth.server";
import { inviteToSession, sessionNotification } from "@/features/instructor/session-delivery.server";
import { ownCourse } from "@/features/instructor/course.service";
import { handleLive, json, liveContext } from "@/features/live/server";
import { scheduleSession } from "@/features/live/services/schedule.service";
import { scheduleSchema } from "@/features/live/schemas";
import { LiveError } from "@/features/live/errors";
import { logger } from "@/lib/utils/logger";

const bodySchema = scheduleSchema.extend({ calendar: calendarProvider.optional() });

/** Solo los LiveError llevan mensajes seguros para el instructor; el resto se resume. */
function describeDeliveryFailure(reason: unknown): { message: string; code?: string; errorType?: string } {
  if (reason instanceof LiveError) return { message: reason.message, code: reason.code };
  return {
    message: "Inténtalo de nuevo desde el detalle de la sesión.",
    code: "unexpected",
    errorType: reason instanceof Error ? reason.name : "unknown",
  };
}

export async function POST(request: Request, { params }: { params: Promise<{ orgSlug: string }> }) {
  return handleLive(async () => {
    const { orgSlug } = await params;
    const context = await liveContext(orgSlug);
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) throw parsed.error;
    const { calendar, ...input } = parsed.data;
    await ownCourse(context, input.course_id);
    const result = await scheduleSession(context, input);
    if (!result.session || result.session.status !== "scheduled") return json(result, 201);
    const path = `/${orgSlug}/live/${result.session.id}`;
    const deliveries = [sessionNotification(context, result.session, path)];
    if (calendar) deliveries.push(inviteToSession(context, result.session, calendar, path));
    const [notification, invitation] = await Promise.allSettled(deliveries);
    const invitationFailure = invitation?.status === "rejected" ? describeDeliveryFailure(invitation.reason) : null;
    if (notification?.status === "rejected") {
      logger.warn("No se enviaron las notificaciones de la sesión", { sessionId: result.session.id, ...describeDeliveryFailure(notification.reason) });
    }
    if (invitationFailure) {
      logger.warn("No se enviaron las invitaciones de calendario de la sesión", { sessionId: result.session.id, provider: calendar, ...invitationFailure });
    }
    const issues = [
      notification?.status === "rejected" ? "No se enviaron las notificaciones de SofLIA." : "",
      invitationFailure ? `No se enviaron las invitaciones del calendario: ${invitationFailure.message}` : "",
    ].filter(Boolean);
    return json({
      ...result,
      ...(issues.length ? { deliveryError: issues.join(" ") } : {}),
      ...(invitationFailure?.code ? { deliveryCode: invitationFailure.code } : {}),
    }, 201);
  });
}
