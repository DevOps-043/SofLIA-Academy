import { NextRequest } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import type { LiveDatabase } from '@/features/live/database.types';
import { handleLive, json, LiveError } from '@/features/live/server';
import { readZoomWebhookBody } from '@/features/live/recordings/events.server';
import { verifyZoomWebhook, zoomChallenge } from '@/features/live/zoom-webhook';
import { applyVideoLifecycle } from '@/features/live/video-lifecycle.server';
import { ingestVideoRecording } from '@/features/live/recordings/video.server';

/** El SDK local no declara live: solo una notificación auténtica de la cuenta Video SDK. */
export async function POST(request: NextRequest) {
  return handleLive(async()=>{
    const secret=process.env.ZOOM_VIDEO_WEBHOOK_SECRET_TOKEN;
    if(!secret)throw new LiveError(503,'Webhook de Video SDK no configurado.');
    const raw=await readZoomWebhookBody(request);
    if(!verifyZoomWebhook(raw,request.headers.get('x-zm-request-timestamp'),request.headers.get('x-zm-signature'),secret))
      throw new LiveError(401,'Firma Video SDK inválida.');
    const event=z.object({event:z.string().max(100),payload:z.unknown()}).parse(JSON.parse(raw));
    if(event.event==='endpoint.url_validation'){
      const payload=z.object({plainToken:z.string().min(1).max(500)}).parse(event.payload);
      return json(zoomChallenge(payload.plainToken,secret));
    }
    const account=z.object({account_id:z.string().min(1).max(200)}).parse(event.payload);
    if(account.account_id!==process.env.ZOOM_VIDEO_ACCOUNT_ID)throw new LiveError(403,'Cuenta Video SDK no autorizada.');
    const db=createAdminClient() as unknown as SupabaseClient<LiveDatabase>;
    // Registra la grabación al terminar Zoom de procesarla; la descarga sigue en el importador.
    if(event.event==='session.recording_completed'){
      await ingestVideoRecording(db,z.object({object:z.unknown()}).parse(event.payload).object);
      return json({received:true});
    }
    if(!['session.started','session.ended'].includes(event.event))return json({received:true});
    await applyVideoLifecycle(db,JSON.parse(raw));
    return json({received:true});
  });
}
