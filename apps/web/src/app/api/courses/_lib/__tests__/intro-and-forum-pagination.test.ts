import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as getIntroVideos } from '@/app/api/courses/[slug]/intro-videos/route';
import { requireUser } from '@/lib/auth/requireUser';
import { resolveHlsUrlForSource } from '@/lib/media/server/hls-source-resolver.server';
import type { Database } from '@/lib/supabase/types';

import { readQuestionResponseTree } from '../question-response-tree';

vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/auth/requireUser', () => ({ requireUser: vi.fn() }));
vi.mock('@/lib/media/server/hls-source-resolver.server', () => ({ resolveHlsUrlForSource: vi.fn() }));

const organizationIds = Array.from({ length: 101 }, (_, i) => 'org-' + String(i).padStart(3, '0'));
const userId = 'user-1';
const videoUrl = 'https://media.example.test/intro.mp4';

async function setup(failMemberships = false) {
  const requests: URL[] = [];
  const sdk = await vi.importActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js');
  const replies = Array.from({ length: 101 }, (_, i) => ({
    id: 'reply-' + i, parent_response_id: i === 100 ? 'reply-0' : null,
    created_at: '2026-11-30T12:00:00Z',
  }));
  const reactions = Array.from({ length: 101 }, (_, i) => ({
    response_id: 'reply-100', reaction_type: 'like', user_id: 'user-' + i,
  }));
  const fetchPage: typeof fetch = async input => {
    const url = new URL(String(input));
    requests.push(url);
    const query = url.searchParams;
    const table = url.pathname.split('/').at(-1);
    const offset = Number(query.get('offset') ?? 0);
    const limit = Number(query.get('limit') ?? 100);
    const batch = (column: string) => query.get(column)?.slice(4, -1).split(',') ?? [];
    if (table === 'course_question_responses') return Response.json(replies.slice(offset, offset + limit));
    if (table === 'course_question_reactions') {
      const ids = batch('response_id');
      return Response.json(reactions.filter(row => ids.includes(row.response_id))
        .filter(row => !query.has('user_id') || query.get('user_id') === 'eq.' + row.user_id)
        .slice(offset, offset + limit));
    }
    if (table === 'courses') return Response.json({ id: 'course-1' });
    if (table === 'organization_users') {
      if (failMemberships && offset > 0) {
        return Response.json({ code: '42501', message: 'Lectura fallida' }, { status: 400 });
      }
      return Response.json(organizationIds
        .filter(id => !query.has('organization_id') || query.get('organization_id') === 'eq.' + id)
        .map(organization_id => ({ organization_id })).slice(offset, offset + limit));
    }
    if (table === 'organization_course_intro_videos') {
      return Response.json(batch('organization_id').includes('org-100') && offset === 0
        ? [{ organization_id: 'org-100', intro_video_url: videoUrl }]
        : []);
    }
    return Response.json([]);
  };
  const client = sdk.createClient<Database>('https://db.example.test', 'token-de-prueba', {
    global: { fetch: fetchPage },
  });
  vi.mocked(createClient).mockReturnValue(client as ReturnType<typeof createClient>);
  return { client, requests };
}

describe('paginación de videos introductorios y respuestas', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireUser).mockResolvedValue({ userId, userRole: 'usuario' } as never);
    vi.mocked(resolveHlsUrlForSource).mockImplementation(async (_client, url) => url);
  });

  it('muestra el video de una membresía posterior y limita cada filtro a organizaciones autorizadas', async () => {
    const { requests } = await setup();
    const response = await getIntroVideos(new NextRequest('https://academy.example.test/api/courses/curso/intro-videos'),
      { params: Promise.resolve({ slug: 'curso' }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ videos: [videoUrl], hasCourseVideo: true });
    const videoRequests = requests.filter(url => url.pathname.endsWith('/organization_course_intro_videos'));
    expect(videoRequests.length).toBeGreaterThan(1);
    for (const url of videoRequests) {
      const ids = url.searchParams.get('organization_id')?.slice(4, -1).split(',') ?? [];
      expect(ids.length).toBeLessThanOrEqual(100);
      expect(ids.every(id => organizationIds.includes(id))).toBe(true);
    }
  });

  it('rechaza una organización solicitada sin membresía antes de leer videos', async () => {
    const { requests } = await setup();
    const response = await getIntroVideos(new NextRequest('https://academy.example.test/api/courses/curso/intro-videos?orgId=ajena'),
      { params: Promise.resolve({ slug: 'curso' }) });
    expect(response.status).toBe(403);
    expect(requests.some(url => url.pathname.endsWith('/organization_course_intro_videos'))).toBe(false);
  });

  it('devuelve error cuando no se puede leer una página de membresías', async () => {
    const { requests } = await setup(true);
    const response = await getIntroVideos(new NextRequest('https://academy.example.test/api/courses/curso/intro-videos'),
      { params: Promise.resolve({ slug: 'curso' }) });
    expect(response.status).toBe(500);
    expect(requests.some(url => url.pathname.endsWith('/organization_course_intro_videos'))).toBe(false);
  });

  it('conserva una respuesta anidada posterior y todas sus reacciones', async () => {
    const { client, requests } = await setup();
    const responses = await readQuestionResponseTree(client, 'question-1', userId);
    expect(responses).toHaveLength(100);
    expect(responses[0].replies).toMatchObject([{ id: 'reply-100', reaction_count: 101, user_reaction: 'like' }]);
    expect(requests.filter(url => url.pathname.endsWith('/course_question_responses'))
      .every(url => url.searchParams.get('question_id') === 'eq.question-1')).toBe(true);
  });
});
