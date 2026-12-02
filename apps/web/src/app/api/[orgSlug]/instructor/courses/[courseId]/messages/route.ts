import { courseMessageSchema, sendCourseMessage } from "@/features/instructor/communication.service";
import { handleLive, json, liveContext } from "@/features/live/server";

export async function POST(request: Request, { params }: { params: Promise<{ orgSlug: string; courseId: string }> }) {
  return handleLive(async () => {
    const { orgSlug, courseId } = await params;
    const context = await liveContext(orgSlug);
    const parsed = courseMessageSchema.safeParse(await request.json());
    if (!parsed.success) throw parsed.error;
    return json(await sendCourseMessage(context, courseId, parsed.data), 201);
  });
}
