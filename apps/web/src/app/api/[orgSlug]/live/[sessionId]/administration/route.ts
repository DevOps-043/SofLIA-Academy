import { readLiveBody } from '@/features/live/request-body';
import { sessionAdministrationSchema } from '@/features/live/session-administration.contract';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleLive, json, liveContext } from '@/features/live/server';
import { editSessionAdministration, readSessionAdministration } from '@/features/live/services/session-administration.service';

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };
export async function GET(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    z.string().uuid().parse(sessionId);
    const context = await liveContext(orgSlug);
    const page = z.coerce.number().int().min(0).max(100000).parse(request.nextUrl.searchParams.get('page') || '0');
    return json(await readSessionAdministration(context, sessionId, page));
  });
}
export async function PATCH(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    z.string().uuid().parse(sessionId);
    const context = await liveContext(orgSlug);
    return json(await editSessionAdministration(context, sessionId, await readLiveBody(request, sessionAdministrationSchema)));
  });
}
