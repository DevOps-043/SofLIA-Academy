import { getEnv } from './transcode-video-background/env';
import { processTranscodeJob } from './transcode-video-background/job-processor';
import type { TranscodeJobPayload } from './transcode-video-background/types';

export const config = { background: true };

export default async function handler(request: Request) {
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (!isAuthorized(request)) {
    console.error('[transcode-bg] Unauthorized request');
    return new Response('Unauthorized', { status: 401 });
  }

  const payload = await parsePayload(request);
  if (!payload) {
    return new Response('Bad Request', { status: 400 });
  }

  console.log(`[transcode-bg] Starting job ${payload.jobId} - ${payload.sourcePath}`);
  await processTranscodeJob(payload);

  return new Response(null, { status: 202 });
}

function isAuthorized(request: Request) {
  const secret = getEnv('TRANSCODING_INTERNAL_SECRET');
  const authHeader = request.headers.get('authorization');
  return Boolean(secret && authHeader === `Bearer ${secret}`);
}

async function parsePayload(request: Request): Promise<TranscodeJobPayload | null> {
  try {
    const payload = (await request.json()) as TranscodeJobPayload;
    if (!payload.jobId || !payload.sourcePath || !payload.sourceUrl || !payload.bucket || !payload.contentType) {
      throw new Error('Missing required fields');
    }
    return payload;
  } catch (error) {
    console.error('[transcode-bg] Invalid payload:', error);
    return null;
  }
}
