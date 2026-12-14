import { z } from 'zod';

const id = z.string().uuid();
export const SCHEDULING_SLOT_TAKEN = 'HYBRID_SCHEDULING_SLOT_TAKEN';
export const schedulingReservationSchema = z.object({
  requestId: id, startsAt: z.string().datetime({ offset: true }), canResume: z.boolean(),
});
export type SchedulingReservation = z.infer<typeof schedulingReservationSchema>;
export const courseSchedulingGuideSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('standard'), courseId: id }),
  z.object({
    kind: z.literal('hybrid'), courseId: id, publicationId: id.nullable(), revision: z.number().int().nullable(),
    enabled: z.boolean(), isAdmin: z.boolean(), canSchedule: z.boolean(), hasMoreSessions: z.boolean(),
    templates: z.array(z.object({ id, title: z.string(), minutes: z.number().int().positive(),
      sessionId: id.nullable(), reservation: schedulingReservationSchema.nullable() })),
    sessions: z.array(z.object({ id, templateId: id.optional(), title: z.string(), startsAt: z.string().datetime({ offset: true }),
      status: z.enum(['scheduled','live','ended','cancelled']), assignedToYou: z.boolean(), canManage: z.boolean() })),
  }),
]);
export type CourseSchedulingGuide = z.infer<typeof courseSchedulingGuideSchema>;
