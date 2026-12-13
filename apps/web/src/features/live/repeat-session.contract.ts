import { z } from 'zod';

export const repeatSessionSchema = z.object({
  request_id: z.string().uuid().transform(value => value.toLowerCase()),
  starts_at: z.string().datetime({ offset: true }),
  confirm: z.literal(true),
}).strict();
