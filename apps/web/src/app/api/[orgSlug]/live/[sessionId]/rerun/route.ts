import { readLiveBody } from '@/features/live/request-body';
import { z } from "zod";
import { calendarProvider } from "@/features/instructor/calendar-auth.server";
import { deliverScheduledSession } from "@/features/instructor/session-delivery.server";
import { handleLive, json, liveContext } from "@/features/live/server";
import { readRerunOptions, rerunSession } from "@/features/live/services/session-rerun.service";

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };

/** El calendario se valida aparte: el contrato de la edición es estricto y no lo incluye. */
const envelope = z.object({ calendar: calendarProvider.optional() }).passthrough();

/** Qué se puede reprogramar a partir de esta sesión y con qué valores. */
export async function GET(_request: Request, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    return json(await readRerunOptions(await liveContext(orgSlug), sessionId));
  });
}

/** Programa una nueva edición (una fecha por solicitud) y avisa a sus participantes. */
export async function POST(request: Request, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const context = await liveContext(orgSlug);
    const { calendar, ...body } = await readLiveBody(request, envelope);
    const { result, scheduler } = await rerunSession(context, sessionId, body, { calendar: !!calendar });
    // Los avisos salen del instructor de la edición y después de fijar su acceso.
    return json({ ...result, ...await deliverScheduledSession(scheduler, result.session, orgSlug, calendar) }, 201);
  });
}
