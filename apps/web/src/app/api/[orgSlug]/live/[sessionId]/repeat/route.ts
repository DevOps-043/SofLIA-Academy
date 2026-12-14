import { readLiveBody } from '@/features/live/request-body';
import { repeatSessionSchema } from '@/features/live/repeat-session.contract';
import { NextRequest } from 'next/server';
import { handleLive, json, liveContext, liveSession, LiveError } from '@/features/live/server';
import { repeatSession } from '@/features/live/services/repeat-session.service';

type Context = { params: Promise<{ orgSlug: string; sessionId: string }> };
export async function POST(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const { orgSlug, sessionId } = await params;
    const context = await liveContext(orgSlug);
    await liveSession(context, sessionId, true);
    const result = await repeatSession(context, sessionId, await readLiveBody(request, repeatSessionSchema));
    const fresh = await liveContext(orgSlug);
    if (fresh.userId !== context.userId) throw new LiveError(403, 'La identidad cambió. Consulta tu historial de sesiones.');
    await liveSession(fresh, result.session.id, true);
    return json({ session: { id: result.session.id } });
  });
}
