import { z } from 'zod';
import { handleLive, json, liveContext, LiveError } from '@/features/live/server';
import { activateHybridPublication } from '@/features/live/hybrid-publications.server';

const activation = z.object({ confirm: z.literal(true) }).strict();
export function POST(request: Request, { params }: { params: Promise<{ orgSlug: string; publicationId: string }> }) {
  return handleLive(async () => {
    const { orgSlug, publicationId } = await params;
    const context = await liveContext(orgSlug);
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new LiveError(415, 'Envía la confirmación como JSON');
    }
    const body = activation.safeParse(await request.json());
    if (!body.success) throw body.error;
    return json(await activateHybridPublication(context, z.string().uuid().parse(publicationId)));
  });
}
