import { z } from 'zod';
import { handleLive, json, liveContext, LiveError } from '@/features/live/server';
import { scheduleHybridTemplate } from '@/features/live/hybrid-publications.server';
import { scheduleSchema } from '@/features/live/schemas';

const bodySchema = z.object({
  templateId: z.string().uuid(), requestId: z.string().uuid(), startsAt: z.string().datetime({ offset: true }),
  title: scheduleSchema.shape.title.optional(),
}).strict();

export function POST(request: Request, { params }: { params: Promise<{ orgSlug: string; publicationId: string }> }) {
  return handleLive(async () => {
    const { orgSlug, publicationId } = await params;
    const context = await liveContext(orgSlug);
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new LiveError(415, 'Envía el horario como JSON');
    }
    const body = bodySchema.safeParse(await request.json());
    if (!body.success) throw body.error;
    return json(await scheduleHybridTemplate(context, {
      ...body.data, publicationId: z.string().uuid().parse(publicationId),
    }), 201);
  });
}
