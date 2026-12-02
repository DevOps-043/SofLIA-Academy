import { handleLive, json, liveContext } from '@/features/live/server';
import { listHybridPublications } from '@/features/live/hybrid-publications.server';

export function GET(_request: Request, { params }: { params: Promise<{ orgSlug: string }> }) {
  return handleLive(async () => json(await listHybridPublications(await liveContext((await params).orgSlug))));
}
