import { z } from 'zod';
import { handleLive, json, liveContext } from '@/features/live/server';
import { readSessionAssignment } from '@/features/live/services/session-administration.service';
export async function GET(_request: Request, { params }: { params: Promise<{ orgSlug: string; sessionId: string }> }) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    z.string().uuid().parse(sessionId);
    return json(await readSessionAssignment(await liveContext(orgSlug), sessionId));
  });
}
