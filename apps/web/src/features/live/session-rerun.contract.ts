import { z } from "zod";
import { LIVE_SESSION_TITLE_MAX_LENGTH } from "./schemas";

/** Fechas que se pueden programar a la vez desde una sesión existente. */
export const RERUN_MAX_DATES = 10;

/**
 * Acceso de la nueva edición: el mismo de la sesión original, toda la organización o los usuarios
 * con el curso asignado (el valor por defecto de cualquier sesión).
 */
export const RERUN_AUDIENCES = ["copy", "organization", "course"] as const;
export type RerunAudience = (typeof RERUN_AUDIENCES)[number];

/**
 * Una nueva edición por fecha. `request_id` lo genera el cliente y se conserva entre reintentos
 * para que la programación sea idempotente.
 */
export const rerunRequestSchema = z.object({
  request_id: z.string().uuid(),
  starts_at: z.string().datetime({ offset: true })
    .refine(value => Date.parse(value) > Date.now(), "La fecha debe ser futura"),
  title: z.string().trim().min(1).max(LIVE_SESSION_TITLE_MAX_LENGTH).optional(),
  audience: z.enum(RERUN_AUDIENCES).default("copy"),
}).strict();

const count = z.number().int().min(0);

export const rerunOptionsSchema = z.object({
  /** Los talleres híbridos se reprograman desde su plantilla aprobada vigente. */
  kind: z.enum(["standard", "hybrid"]),
  canRerun: z.boolean(),
  /** Por qué no se puede: sin permiso, o plantilla/curso híbrido no disponible. */
  reason: z.enum(["forbidden", "template_unavailable"]).nullable(),
  /** Quien programa no es el autor: la edición queda a cargo del autor del curso. */
  delegated: z.boolean(),
  instructorName: z.string(),
  titleEditable: z.boolean(),
  source: z.object({
    title: z.string(),
    duration_minutes: z.number().int(),
    session_type: z.enum(["meeting", "webinar"]),
  }),
  audience: z.object({ mode: z.enum(["course", "organization", "selected"]), users: count, teams: count }).nullable(),
  /** Personas que entrarían con cada opción; null si no se pudo calcular. */
  totals: z.object({ course: count, organization: count }).nullable(),
  /** Reprogramaciones ya creadas a partir de esta sesión. */
  editions: z.array(z.object({ id: z.string().uuid(), starts_at: z.string(), status: z.string() })).max(50),
});

export const rerunResultSchema = z.object({
  session: z.object({ id: z.string().uuid(), starts_at: z.string() }).passthrough(),
  audience: z.enum(["copied", "organization", "course", "failed"]),
  dropped: count.default(0),
  deliveryError: z.string().optional(),
}).passthrough();

export type RerunRequest = z.input<typeof rerunRequestSchema>;
export type RerunOptions = z.infer<typeof rerunOptionsSchema>;
export type RerunResult = z.infer<typeof rerunResultSchema>;
