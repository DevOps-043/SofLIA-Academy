import { getClientIP, rateLimitMiddleware, RateLimitTier } from '@/lib/rate-limit/advanced-rate-limit';
import { executeHybridPublicationOperation } from '@/lib/course-import/hybrid-publication-receiver.server';
import { HybridPublicationError, readHybridPublicationOperation } from '@/lib/course-import/hybrid-publication-transport.server';

export const runtime = 'nodejs';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'no-store' };

function rateLimit(request: Request, scope: string) {
  const response = rateLimitMiddleware(request, RateLimitTier.API_MUTATION, `hybrid-publication:${scope}`);
  response?.headers.set('Cache-Control', 'no-store');
  return response;
}

export async function POST(request: Request) {
  try {
    const ipLimit = rateLimit(request, `ip:${getClientIP(request)}`);
    if (ipLimit) return ipLimit;
    const operation = await readHybridPublicationOperation(request, process.env.COURSEFORGE_API_KEY);
    const actorLimit = rateLimit(request, `actor:${operation.actor_id}`);
    if (actorLimit) return actorLimit;
    return Response.json(await executeHybridPublicationOperation(operation), { headers });
  } catch (error) {
    const known = error instanceof HybridPublicationError;
    return Response.json({
      error: known ? error.code : 'HYBRID_PUBLICATION_UNAVAILABLE',
    }, { status: known ? error.status : 503, headers });
  }
}
