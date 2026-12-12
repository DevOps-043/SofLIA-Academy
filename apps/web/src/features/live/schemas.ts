import { z } from "zod";
export const LIVE_SESSION_TITLE_MAX_LENGTH = 160;
export const LIVE_SESSION_DESCRIPTION_MAX_LENGTH = 4000;
export const LIVE_SESSION_MIN_DURATION_MINUTES = 15;
export const LIVE_SESSION_MAX_DURATION_MINUTES = 480;
export const scheduleSchema = z.object({
  request_id: z.string().uuid(),
  course_id: z.string().uuid(),
  title: z.string().trim().min(1).max(LIVE_SESSION_TITLE_MAX_LENGTH),
  description: z.string().trim().max(LIVE_SESSION_DESCRIPTION_MAX_LENGTH).default(""),
  starts_at: z
    .string()
    .datetime({ offset: true })
    .refine((v) => Date.parse(v) > Date.now(), "La fecha debe ser futura"),
  duration_minutes: z.number().int().min(LIVE_SESSION_MIN_DURATION_MINUTES).max(LIVE_SESSION_MAX_DURATION_MINUTES),
  session_type: z.enum(["meeting", "webinar"]).default("meeting"),
});
export function canTransition(from: string, to: string) {
  return (
    (from === "scheduled" && ["live", "cancelled"].includes(to)) ||
    (from === "live" && to === "ended")
  );
}
