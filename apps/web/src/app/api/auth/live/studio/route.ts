import { NextRequest, NextResponse } from 'next/server';
import { rateLimitMiddleware, RateLimitTier } from '@/lib/rate-limit/advanced-rate-limit';
import { handleLive, json } from '@/features/live/server';
import { verifiedHubUser, hubActorContext, readWorkspaceBody } from '@/features/live/hub-auth.server';
import { STUDIO_QUIZ_HEADER, STUDIO_RECORDING_NOTICE_HEADER, STUDIO_RECORDING_NOTICE_VERSION, STUDIO_TUTOR_HEADER, STUDIO_TUTOR_SETTINGS_HEADER, STUDIO_CLOCK_ALARM_HEADER, STUDIO_RATING_HEADER, studioRequestSchema } from '@/features/live/live-studio.contract';
import { executeStudio } from '@/features/live/studio.service';

export async function POST(request: NextRequest) {
  return handleLive(async () => {
    const userId = await verifiedHubUser(request);
    const input = studioRequestSchema.parse(await readWorkspaceBody(request));
    const limited = rateLimitMiddleware(request, input.operation.type === 'snapshot' ? RateLimitTier.API_READ : RateLimitTier.API_MUTATION, userId);
    if (limited) return new NextResponse(limited.body, { status: limited.status, headers: { ...Object.fromEntries(new Headers(limited.headers)), 'Cache-Control': 'no-store' } });
    const context = await hubActorContext(userId, input.organization_slug);
    const recordingNoticeVersion: typeof STUDIO_RECORDING_NOTICE_VERSION | undefined = request.headers.get(STUDIO_RECORDING_NOTICE_HEADER) === String(STUDIO_RECORDING_NOTICE_VERSION)
      ? STUDIO_RECORDING_NOTICE_VERSION : undefined;
    const operation = input.operation.type === 'zoom'
      ? { ...input.operation, recording_notice_version: recordingNoticeVersion }
      : input.operation;
    const capabilities = {
      ...(request.headers.get('X-Soflia-Studio-Preparation-Receipt') === '1' ? { preparationReceipt: true } : {}),
      ...(request.headers.get(STUDIO_TUTOR_SETTINGS_HEADER) === '1' ? { tutorSettings: true } : {}),
      ...(request.headers.get(STUDIO_CLOCK_ALARM_HEADER) === '1' ? { clockAlarm: true } : {}),
      ...(request.headers.get(STUDIO_QUIZ_HEADER) === '1' ? { quizSets: true } : {}),
      ...(request.headers.get(STUDIO_RATING_HEADER) === '1' ? { rating: true } : {}),
      lifecycle: request.headers.get('X-Soflia-Studio-Lifecycle') === '1',
      participation: request.headers.get('X-Soflia-Studio-Participation') === '1' || input.participation_version === 1,
      preparation: request.headers.get('X-Soflia-Studio-Preparation') === '1',
      documents: request.headers.get('X-Soflia-Studio-Documents') === '1',
      rooms: request.headers.get('X-Soflia-Studio-Rooms') === '1',
      tutor: request.headers.get(STUDIO_TUTOR_HEADER) === '1',
    };
    const response = json(await executeStudio(context, input.session_id, operation, capabilities));
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  });
}
