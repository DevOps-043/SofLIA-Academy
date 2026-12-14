import { handleLive, json, liveContext } from '@/features/live/server';
import { readCourseSchedulingGuide } from '@/features/live/services/scheduling-guide.service';

export function GET(_request: Request, { params }: {
  params: Promise<{ orgSlug: string; courseId: string }>;
}) {
  return handleLive(async () => {
    const { orgSlug, courseId } = await params;
    return json(await readCourseSchedulingGuide(await liveContext(orgSlug), courseId));
  });
}
