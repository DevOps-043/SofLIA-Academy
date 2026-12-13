import { NextRequest } from "next/server";
import { z } from "zod";
import { handleLive, json, liveContext } from "@/features/live/server";
import { audienceQuerySchema } from "@/features/live/session-audience.contract";
import { readSessionAudienceMembers } from "@/features/live/services/session-audience.service";

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };

/** Quién puede ingresar hoy a la sesión, según el acceso guardado. */
export async function GET(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const session = z.string().uuid().parse(sessionId);
    const query = audienceQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    return json(await readSessionAudienceMembers(await liveContext(orgSlug), session, query));
  });
}
