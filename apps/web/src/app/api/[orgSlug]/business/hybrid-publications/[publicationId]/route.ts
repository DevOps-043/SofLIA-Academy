import { z } from 'zod';
import { handleLive, json, liveContext } from '@/features/live/server';
import { readHybridPublication } from '@/features/live/hybrid-publications.server';

export function GET(_request: Request, { params }: { params: Promise<{ orgSlug: string; publicationId: string }> }) {
  return handleLive(async () => {
    const { orgSlug, publicationId } = await params;
    return json(await readHybridPublication(await liveContext(orgSlug), z.string().uuid().parse(publicationId)));
  });
}
