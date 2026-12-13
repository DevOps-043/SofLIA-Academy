import { administrationFailure } from '@/features/live/services/session-administration.service';
import "server-only";
import { z } from "zod";
import { getBaseUrl } from "@/lib/env";
import { checked, LiveError, requiredData, type LiveContext } from "@/features/live/server";
import type { LiveSession } from "@/features/live/types";
import { logger } from "@/lib/utils/logger";
import { calendarAccessToken, calendarProvider, type CalendarProvider } from "./calendar-auth.server";
import {
  classifyCalendarProviderFailure, unreachableCalendarFailure, type CalendarProviderFailure,
} from "./calendar-provider-error";
import { notifyCourse } from "./communication.service";

const googleEvents = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const microsoftEvents = "https://graph.microsoft.com/v1.0/me/events";

export async function inviteToSession(context: LiveContext, session: LiveSession, provider: CalendarProvider, path: string) {
  if (session.instructor_id !== context.userId) throw new LiveError(403, "La sesión pertenece a otro instructor.");
  const existing = checked(await context.db.from("instructor_calendar_events")
    .select("provider,remote_id").eq("session_id", session.id).maybeSingle());
  if (existing) {
    if (existing.provider !== provider) throw new LiveError(409, "La sesión ya tiene invitaciones en otro calendario.");
    if (existing.remote_id) return;
  }

  const [accessToken, emails] = await Promise.all([
    calendarAccessToken(context, provider),
    context.db.rpc("instructor_session_attendee_emails", {
      p_org: context.orgId, p_user: context.userId, p_session: session.id,
    }).then((result) => {
      if (result.error) {
        logger.error("No se pudo resolver la audiencia de la invitación", { sessionId: session.id, dbError: result.error.message });
        throw new LiveError(503, "No se pudo consultar a los alumnos invitados. Inténtalo de nuevo.", "calendar_audience_unavailable");
      }
      return requiredData(result);
    }),
  ]);
  const reserved = await context.db.rpc('live_reserve_session_invitation', {
    p_org: context.orgId, p_user: context.userId, p_session: session.id,
    p_starts: session.starts_at, p_provider: provider,
  });
  if (reserved.error) {
    logger.warn("No se pudo reservar la invitación de calendario", { sessionId: session.id, provider, dbError: reserved.error.message });
    administrationFailure(reserved.error.message);
  }
  const reservation = requiredData(await context.db.from("instructor_calendar_events")
    .select("provider,remote_id").eq("session_id", session.id).maybeSingle());
  if (reservation.provider !== provider) throw new LiveError(409, "La sesión ya tiene un calendario seleccionado.");
  if (reservation.remote_id) return;

  const start = new Date(session.starts_at);
  const end = new Date(start.getTime() + session.duration_minutes * 60000);
  const description = `Abrir sesión en SofLIA Hub: ${new URL(path, getBaseUrl())}`;
  const googleId = session.id.replaceAll("-", "");
  const google = provider === "google";
  const body = google ? {
    id: googleId, summary: session.title, description, status: "confirmed",
    start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() },
    attendees: emails.map((email) => ({ email })),
    guestsCanInviteOthers: false, guestsCanSeeOtherGuests: false,
  } : {
    transactionId: session.id, subject: session.title,
    body: { contentType: "text", content: description }, hideAttendees: true,
    start: { dateTime: start.toISOString().slice(0, -1), timeZone: "UTC" },
    end: { dateTime: end.toISOString().slice(0, -1), timeZone: "UTC" },
    attendees: emails.map((address) => ({ type: "required", emailAddress: { address } })),
  };
  const created = await calendarRequest(provider, session.id, google ? `${googleEvents}?sendUpdates=all` : microsoftEvents, {
    method: "POST", accessToken, body,
  });
  let remoteId: string;
  if (google && created.status === 409) {
    // Google reserva el id de un evento cancelado: al reinvitar tras cancelar, el POST devuelve 409
    // y el evento seguiría cancelado. Se restaura con PUT para que los alumnos reciban la invitación.
    await calendarRequest(provider, session.id, `${googleEvents}/${googleId}?sendUpdates=all`, {
      method: "PUT", accessToken, body,
    });
    remoteId = googleId;
  } else {
    remoteId = z.object({ id: z.string().min(1) }).parse(await created.json()).id;
  }
  checked(await context.db.from("instructor_calendar_events").update({ remote_id: remoteId })
    .eq("session_id", session.id).eq("provider", provider));
  logger.info("Invitaciones de calendario enviadas", { sessionId: session.id, provider, attendees: emails.length });
  const state = checked(await context.db.from("live_sessions").select("status").eq("id", session.id).maybeSingle());
  if (state?.status === "cancelled") await cancelSessionInvitations(context, session);
}

/**
 * Llama al proveedor y convierte cualquier rechazo en un LiveError con causa accionable.
 * El 409 de Google se devuelve al llamador porque indica un id reservado, no un fallo.
 */
async function calendarRequest(
  provider: CalendarProvider, sessionId: string, url: string,
  { method, accessToken, body }: { method: "POST" | "PUT"; accessToken: string; body: unknown },
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method, cache: "no-store", signal: AbortSignal.timeout(12000),
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw calendarFailure(unreachableCalendarFailure(provider), sessionId, provider);
  }
  if (response.ok || (provider === "google" && method === "POST" && response.status === 409)) return response;
  const payload: unknown = await response.json().catch(() => null);
  throw calendarFailure(classifyCalendarProviderFailure(provider, response.status, payload), sessionId, provider, response.status);
}

function calendarFailure(
  failure: CalendarProviderFailure, sessionId: string, provider: CalendarProvider, httpStatus?: number,
): LiveError {
  // Solo metadatos técnicos: sin tokens, correos ni cuerpo completo del proveedor.
  logger.warn("El calendario rechazó las invitaciones de la sesión", {
    sessionId, provider, httpStatus, code: failure.code, providerReason: failure.providerReason,
  });
  return new LiveError(failure.status, failure.message, failure.code);
}

export async function sessionNotification(context: LiveContext, session: LiveSession, path: string) {
  await notifyCourse(context, {
    courseId: session.course_id, requestId: session.id,
    kind: "session", title: `Nueva sesión: ${session.title}`,
    message: "Consulta la fecha y abre la sesión desde tu agenda de SofLIA.",
    url: path,
  });
}

/** Solo los LiveError llevan mensajes seguros para el instructor; el resto se resume. */
function describeDeliveryFailure(reason: unknown): { message: string; code?: string; errorType?: string } {
  if (reason instanceof LiveError) return { message: reason.message, code: reason.code };
  return {
    message: "Inténtalo de nuevo desde el detalle de la sesión.",
    code: "unexpected",
    errorType: reason instanceof Error ? reason.name : "unknown",
  };
}

/**
 * Avisa de una sesión recién programada: notificación en SofLIA y, si se eligió, invitación de
 * calendario. Los fallos no deshacen la sesión; se devuelven para mostrarlos al instructor.
 */
export async function deliverScheduledSession(
  context: LiveContext, session: LiveSession, orgSlug: string, calendar?: CalendarProvider,
): Promise<{ deliveryError?: string; deliveryCode?: string }> {
  if (session.status !== "scheduled") return {};
  const path = `/${orgSlug}/live/${session.id}`;
  const deliveries = [sessionNotification(context, session, path)];
  if (calendar) deliveries.push(inviteToSession(context, session, calendar, path));
  const [notification, invitation] = await Promise.allSettled(deliveries);
  const invitationFailure = invitation?.status === "rejected" ? describeDeliveryFailure(invitation.reason) : null;
  if (notification?.status === "rejected") {
    logger.warn("No se enviaron las notificaciones de la sesión", { sessionId: session.id, ...describeDeliveryFailure(notification.reason) });
  }
  if (invitationFailure) {
    logger.warn("No se enviaron las invitaciones de calendario de la sesión", { sessionId: session.id, provider: calendar, ...invitationFailure });
  }
  const issues = [
    notification?.status === "rejected" ? "No se enviaron las notificaciones de SofLIA." : "",
    invitationFailure ? `No se enviaron las invitaciones del calendario: ${invitationFailure.message}` : "",
  ].filter(Boolean);
  return {
    ...(issues.length ? { deliveryError: issues.join(" ") } : {}),
    ...(invitationFailure?.code ? { deliveryCode: invitationFailure.code } : {}),
  };
}

export async function cancelSessionInvitations(context: LiveContext, session: LiveSession) {
  if (session.instructor_id !== context.userId) return;
  const event = checked(await context.db.from("instructor_calendar_events")
    .select("provider,remote_id").eq("session_id", session.id).maybeSingle());
  if (!event) return;
  if (!event.remote_id) throw new LiveError(409, "La invitación del calendario aún se está confirmando.");
  const provider = calendarProvider.parse(event.provider);
  const token = await calendarAccessToken(context, provider);
  const id = encodeURIComponent(event.remote_id);
  const url = provider === "google"
    ? `${googleEvents}/${id}?sendUpdates=all`
    : `${microsoftEvents}/${id}`;
  const response = await fetch(url, {
    method: "DELETE", headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    throw new LiveError(503, "No se pudo cancelar la invitación del calendario.");
  }
  checked(await context.db.from("instructor_calendar_events").delete().eq("session_id", session.id));
}
