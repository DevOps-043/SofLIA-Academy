import { readLiveBody } from '@/features/live/request-body';
import { z } from 'zod';
import { rateLimitMiddleware, RateLimitTier } from '@/lib/rate-limit/advanced-rate-limit';
import { handleLive, json, liveContext, LiveError } from '@/features/live/server';
import { sessionInsightsRequestSchema } from '@/features/live/session-metrics.contract';
import { generateSessionInsights } from '@/features/live/services/session-insights/generate.server';

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };

/** «Cómo mejorar»: genera recomendaciones con IA bajo demanda, con límite por usuario. */
export async function POST(request: Request, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    z.string().uuid().parse(sessionId);
    const context = await liveContext(orgSlug);
    if (rateLimitMiddleware(request, RateLimitTier.AI_GENERATION, `live-insights:${context.userId}`)) {
      throw new LiveError(429, 'Alcanzaste el límite de recomendaciones. Intenta de nuevo en unos minutos.');
    }
    const { locale } = await readLiveBody(request, sessionInsightsRequestSchema);
    return json({ insights: await generateSessionInsights(context, sessionId, locale) });
  });
}
