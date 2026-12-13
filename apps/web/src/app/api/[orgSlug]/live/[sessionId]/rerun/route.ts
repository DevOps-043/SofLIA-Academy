import { z } from "zod";
import { calendarProvider } from "@/features/instructor/calendar-auth.server";
import { deliverScheduledSession } from "@/features/instructor/session-delivery.server";
import { handleLive, json, liveContext } from "@/features/live/server";
import { readRerunOptions, rerunSession } from "@/features/live/services/session-rerun.service";

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };

/** El calendario se valida aparte: el contrato de la edición es estricto y no lo incluye. */
const envelope = z.object({ calendar: calendarProvider.optional() }).passthrough();

/** Qué se puede programar a partir de esta sesión y con qué valores por defecto. */
export async function GET(_request: Request, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    return json(await readRerunOptions(await liveContext(orgSlug), orgSlug, sessionId));
  });
}

/** Programa una nueva edición (una fecha por solicitud) y avisa a los participantes. */
export async function POST(request: Request, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const context = await liveContext(orgSlug);
    const { calendar, ...body } = envelope.parse(await request.json());
    const result = await rerunSession(context, sessionId, body);
    // Los avisos se envían después de copiar el acceso: los destinatarios dependen de él.
    return json({ ...result, ...await deliverScheduledSession(context, result.session, orgSlug, calendar) }, 201);
  });
}
