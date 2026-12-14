import type { z } from 'zod';

/** Valida antes de invocar el servicio y conserva los errores de entrada de handleLive. */
export async function readLiveBody<T extends z.ZodTypeAny>(request: Request, schema: T): Promise<z.output<T>> {
  const result = schema.safeParse(await request.json());
  if (!result.success) throw result.error;
  return result.data;
}
