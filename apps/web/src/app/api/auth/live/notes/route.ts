import { NextRequest, NextResponse } from 'next/server';
import { rateLimitMiddleware, RateLimitTier } from '@/lib/rate-limit/advanced-rate-limit';
import { handleLive, json, liveSession } from '@/features/live/server';
import { verifiedHubUser, hubActorContext, readWorkspaceBody } from '@/features/live/hub-auth.server';
import { liveNotesRequestSchema, type LiveNotesOperation } from '@/features/live/live-notes.contract';
import { executeLiveNotes } from '@/features/live/live-notes.service';

/** 128 KiB: el HTML enriquecido del apunte llega a 80 000 caracteres más el sobre JSON. */
const notesBodyLimit = 131072;

function rateTier(type: LiveNotesOperation['type']): RateLimitTier {
  if (type === 'assist') return RateLimitTier.AI_GENERATION;
  return type === 'context' || type === 'list' || type === 'get' ? RateLimitTier.API_READ : RateLimitTier.API_MUTATION;
}

/**
 * Libro de apuntes desde Hub: identidad por bearer y curso derivado de la sesión, nunca del cliente.
 * Cualquier persona autorizada a asistir a la sesión (o su instructor) gestiona sus apuntes del curso.
 */
export async function POST(request: NextRequest) {
  return handleLive(async () => {
    const userId = await verifiedHubUser(request);
    const input = liveNotesRequestSchema.parse(await readWorkspaceBody(request, notesBodyLimit));
    const limited = rateLimitMiddleware(request, rateTier(input.operation.type), userId);
    if (limited) return new NextResponse(limited.body, { status: limited.status, headers: { ...Object.fromEntries(new Headers(limited.headers)), 'Cache-Control': 'no-store' } });
    const context = await hubActorContext(userId, input.organization_slug);
    const { session } = await liveSession(context, input.session_id);
    return json(await executeLiveNotes(context, session, input.operation, {
      organizationSlug: input.organization_slug,
      origin: request.nextUrl.origin,
    }));
  });
}
