import { calendarProvider } from "@/features/instructor/calendar-auth.server";
import { deliverScheduledSession } from "@/features/instructor/session-delivery.server";
import { ownCourse } from "@/features/instructor/course.service";
import { handleLive, json, liveContext } from "@/features/live/server";
import { scheduleSession } from "@/features/live/services/schedule.service";
import { scheduleSchema } from "@/features/live/schemas";

const bodySchema = scheduleSchema.extend({ calendar: calendarProvider.optional() });

export async function POST(request: Request, { params }: { params: Promise<{ orgSlug: string }> }) {
  return handleLive(async () => {
    const { orgSlug } = await params;
    const context = await liveContext(orgSlug);
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) throw parsed.error;
    const { calendar, ...input } = parsed.data;
    await ownCourse(context, input.course_id);
    const result = await scheduleSession(context, input);
    if (!result.session) return json(result, 201);
    return json({ ...result, ...await deliverScheduledSession(context, result.session, orgSlug, calendar) }, 201);
  });
}
