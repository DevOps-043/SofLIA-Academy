import { readLiveBody } from '@/features/live/request-body';
import { NextRequest } from "next/server";
import { z } from "zod";
import { handleLive, json, liveContext } from "@/features/live/server";
import { audienceQuerySchema, audienceUpdateSchema } from "@/features/live/session-audience.contract";
import { readSessionAudience, saveSessionAudience } from "@/features/live/services/session-audience.service";

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const session = z.string().uuid().parse(sessionId);
    const query = audienceQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    return json(await readSessionAudience(await liveContext(orgSlug), session, query));
  });
}

export async function PUT(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const session = z.string().uuid().parse(sessionId);
    const context = await liveContext(orgSlug);
    return json(await saveSessionAudience(context, session, await readLiveBody(request, audienceUpdateSchema)));
  });
}
