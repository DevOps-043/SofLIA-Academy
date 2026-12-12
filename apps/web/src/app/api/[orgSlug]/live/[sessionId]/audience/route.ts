import { NextRequest } from "next/server";
import { z } from "zod";
import { handleLive, json, LiveError, liveContext } from "@/features/live/server";
import { audienceDirectorySchema, audienceUpdateSchema } from "@/features/live/session-audience.contract";

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };
const directoryQuery = z.object({
  q: z.string().trim().max(120).default(""),
  page: z.coerce.number().int().min(0).max(10000).default(0),
});
const errors: Record<string, [number, string]> = {
  LIVE_NOT_FOUND: [404, "No se encontró la sesión."],
  LIVE_FORBIDDEN: [403, "Solo el instructor asignado a la sesión puede gestionar sus participantes."],
  AUDIENCE_CLOSED: [409, "La sesión ya está cerrada."],
  AUDIENCE_CONFLICT: [409, "Los permisos cambiaron. Actualiza la lista antes de guardar."],
  AUDIENCE_INVALID: [400, "Algunos usuarios o equipos ya no están disponibles en esta organización."],
};

function checkAudienceError(error: { message: string } | null) {
  if (!error) return;
  const known = Object.hasOwn(errors, error.message);
  const [status, message] = known ? errors[error.message] : [503, "No se pudieron consultar o guardar los participantes."] as const;
  throw new LiveError(status, message, known ? error.message : undefined);
}

export async function GET(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const session = z.string().uuid().parse(sessionId);
    const query = directoryQuery.parse(Object.fromEntries(request.nextUrl.searchParams));
    const { db, orgId, userId } = await liveContext(orgSlug);
    const result = await db.rpc("live_read_session_audience", {
      p_org: orgId, p_user: userId, p_session: session, p_query: query.q, p_offset: query.page * 50,
    });
    checkAudienceError(result.error);
    const directory = audienceDirectorySchema.safeParse(result.data);
    if (!directory.success) throw new LiveError(503, "Academy devolvió una lista de participantes incompatible.");
    return json(directory.data);
  });
}

export async function PUT(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const session = z.string().uuid().parse(sessionId);
    const { db, orgId, userId } = await liveContext(orgSlug);
    const input = audienceUpdateSchema.parse(await request.json());
    const result = await db.rpc("live_save_session_audience", {
      p_org: orgId, p_user: userId, p_session: session, p_revision: input.revision, p_mode: input.mode,
      p_users: [...input.user_ids].sort(), p_teams: [...input.team_ids].sort(),
    });
    checkAudienceError(result.error);
    return json({ revision: result.data });
  });
}
