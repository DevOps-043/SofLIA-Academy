import 'server-only';
import { z } from 'zod';
import type { LiveContext } from './server';
import { LiveError } from './errors';

export const videoLifecycleEventSchema = z.object({
  event: z.enum(['session.started','session.ended']),
  event_ts: z.number().int().nonnegative(),
  payload: z.object({ account_id: z.string().min(1).max(200), object: z.object({
    session_id: z.string().min(1).max(256), session_name: z.string().min(1).max(200),
    session_key: z.string().uuid(), start_time: z.string().datetime({offset:true}),
    end_time: z.string().datetime({offset:true}).optional(),
  }) }),
}).superRefine((value,ctx)=>{
  if(value.event==='session.ended' && !value.payload.object.end_time)
    ctx.addIssue({code:'custom',path:['payload','object','end_time'],message:'Falta la confirmación del cierre.'});
});
export async function applyVideoLifecycle(db: LiveContext['db'], input: unknown) {
  const event=videoLifecycleEventSchema.parse(input);
  const item=event.payload.object;
  if(event.payload.account_id!==process.env.ZOOM_VIDEO_ACCOUNT_ID)throw new LiveError(403,'Cuenta Video SDK no autorizada.');
  const result=await db.rpc('live_apply_video_lifecycle',{
    p_session:item.session_key,p_account:event.payload.account_id,p_name:item.session_name,
    p_instance:item.session_id,p_start:item.start_time,
    ...(event.event==='session.ended'?{p_end:item.end_time!}:{}),
  });
  if(result.error){
    if(result.error.message.includes('LIVE_VIDEO_NOT_FOUND'))throw new LiveError(404,'Aula Video SDK no encontrada.');
    if(result.error.message.includes('LIVE_VIDEO_FORBIDDEN'))throw new LiveError(403,'El evento Video SDK no corresponde al aula autorizada.');
    if(/LIVE_VIDEO_(INPUT|INSTANCE_CONFLICT)/.test(result.error.message))throw new LiveError(400,'Los tiempos o la instancia Video SDK no son válidos.');
    throw new LiveError(503,'No se pudo registrar la confirmación de Video SDK.');
  }
  return result.data;
}
