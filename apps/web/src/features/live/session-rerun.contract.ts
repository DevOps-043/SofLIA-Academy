import { z } from "zod";
import { LIVE_SESSION_TITLE_MAX_LENGTH } from "./schemas";

/** Fechas que se pueden programar a la vez desde una sesión existente. */
export const RERUN_MAX_DATES = 10;

/**
 * Una nueva edición por fecha. `request_id` lo genera el cliente y se conserva entre reintentos
 * para que la programación sea idempotente (live_scheduling_requests).
 */
export const rerunRequestSchema = z.object({
  request_id: z.string().uuid(),
  starts_at: z.string().datetime({ offset: true })
    .refine(value => Date.parse(value) > Date.now(), "La fecha debe ser futura"),
  title: z.string().trim().min(1).max(LIVE_SESSION_TITLE_MAX_LENGTH).optional(),
  copy_audience: z.boolean().default(true),
}).strict();

const audienceSummary = z.object({
  mode: z.enum(["course", "organization", "selected"]),
  users: z.number().int().min(0),
  teams: z.number().int().min(0),
});

export const rerunOptionsSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("standard"),
    /** Solo el autor del curso crea sesiones (misma regla que la programación normal). */
    canRerun: z.boolean(),
    source: z.object({
      title: z.string(),
      description: z.string(),
      duration_minutes: z.number().int(),
      session_type: z.enum(["meeting", "webinar"]),
    }),
    audience: audienceSummary.nullable(),
  }),
  z.object({
    kind: z.literal("hybrid"),
    /** Talleres híbridos: la nueva edición sale de su plantilla aprobada. */
    href: z.string(),
  }),
]);

export const rerunResultSchema = z.object({
  session: z.object({ id: z.string().uuid(), starts_at: z.string() }).passthrough(),
  audience: z.enum(["copied", "default", "failed"]),
  dropped: z.number().int().min(0).default(0),
  deliveryError: z.string().optional(),
}).passthrough();

export type RerunRequest = z.input<typeof rerunRequestSchema>;
export type RerunOptions = z.infer<typeof rerunOptionsSchema>;
export type RerunResult = z.infer<typeof rerunResultSchema>;
