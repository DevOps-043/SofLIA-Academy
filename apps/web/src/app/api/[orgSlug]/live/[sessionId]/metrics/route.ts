import { z } from 'zod';
import { handleLive, json, liveContext } from '@/features/live/server';
import { readSessionMetrics } from '@/features/live/services/session-metrics.service';

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };

/** Métricas agregadas para el instructor asignado o un administrador de la organización. */
export async function GET(_request: Request, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    z.string().uuid().parse(sessionId);
    return json(await readSessionMetrics(await liveContext(orgSlug), sessionId));
  });
}
