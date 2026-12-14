import { NextRequest, NextResponse } from 'next/server';
import { rateLimitMiddleware, RateLimitTier } from '@/lib/rate-limit/advanced-rate-limit';
import { handleLive, json, liveSession } from '@/features/live/server';
import { verifiedHubUser, hubActorContext, readWorkspaceBody } from '@/features/live/hub-auth.server';
import { liveNotesRequestSchema } from '@/features/live/live-notes.contract';
import { executeLiveNotes } from '@/features/live/live-notes.service';

/** Libro de apuntes desde Hub: identidad por bearer y curso derivado de la sesión, nunca del cliente. */
export async function POST(request: NextRequest) {
  return handleLive(async () => {
    const userId = await verifiedHubUser(request);
    const input = liveNotesRequestSchema.parse(await readWorkspaceBody(request, 65536));
    const mutation = input.operation.type === 'create' || input.operation.type === 'delete';
    const limited = rateLimitMiddleware(request, mutation ? RateLimitTier.API_MUTATION : RateLimitTier.API_READ, userId);
    if (limited) return new NextResponse(limited.body, { status: limited.status, headers: { ...Object.fromEntries(new Headers(limited.headers)), 'Cache-Control': 'no-store' } });
    const context = await hubActorContext(userId, input.organization_slug);
    const { session } = await liveSession(context, input.session_id);
    return json(await executeLiveNotes(context, session, input.operation));
  });
}
