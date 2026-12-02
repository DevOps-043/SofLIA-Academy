import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

import { GET as getBusinessProgress } from '@/app/api/[orgSlug]/business/progress/route';
import { requireBusiness } from '@/lib/auth/requireBusiness';
import { createClient as createServerClient } from '@/lib/supabase/server';
import type { Database } from '@/lib/supabase/types';

import { readBusinessCourseAnalytics } from '../business-course-analytics.server';

vi.mock('@/lib/auth/requireBusiness', () => ({ requireBusiness: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const organizationId = 'org-1';
const courseId = 'course-1';

function setup(failEnrollmentPage = false) {
  const requests: URL[] = [];
  const members = Array.from({ length: 101 }, (_, i) => ({ user_id: 'member-' + i }));
  const enrollments = [
    { enrollment_id: 'enrollment-1', organization_id: organizationId, user_id: 'member-100',
      enrollment_status: 'completed', overall_progress_percentage: 100 },
    { enrollment_id: 'enrollment-2', organization_id: 'org-2', user_id: 'member-100',
      enrollment_status: 'active', overall_progress_percentage: 10 },
  ];

  const fetchPage: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    const query = url.searchParams;
    const table = url.pathname.split('/').at(-1);
    const offset = Number(query.get('offset') ?? 0);
    const limit = Number(query.get('limit') ?? 100);
    const userIds = query.get('user_id')?.slice(4, -1).split(',') ?? [];
    switch (table) {
      case 'courses':
        return Response.json({ id: courseId, title: 'Curso' });
      case 'organization_users':
        return Response.json(members.slice(offset, offset + limit));
      case 'organization_course_assignments':
        return Response.json(userIds.includes('member-100') && offset === 0 ? [{ id: 'assignment-1', status: 'completed' }] : []);
      case 'user_course_enrollments':
        if (failEnrollmentPage && offset > 0) {
          return Response.json({ code: '42501', message: 'Sin acceso a matrículas' }, { status: 400 });
        }
        return Response.json(enrollments.filter(row => userIds.includes(row.user_id))
          .filter(row => !query.has('organization_id') || query.get('organization_id') === 'eq.' + row.organization_id)
          .slice(offset, offset + limit));
      case 'course_lessons':
        return Response.json(offset === 0 ? [{ lesson_id: 'lesson-1', lesson_title: 'Lección' }] : []);
      case 'user_lesson_progress':
        if (query.has('user_id')) {
          return Response.json(userIds.includes('member-100') && offset === 0 ? [{ time_spent_minutes: 120 }] : []);
        }
        return Response.json(offset === 0 ? [
          { lesson_id: 'lesson-1', is_completed: false, video_progress_percentage: 40 },
        ] : []);
      case 'course_reviews':
        return Response.json(Array.from({ length: 101 }, () => ({ rating: 5 })).slice(offset, offset + limit));
      default:
        return Response.json([]);
    }
  };
  const client = createClient<Database>('https://db.example.test', 'token-de-prueba', {
    global: { fetch: fetchPage },
  });
  return { client, requests };
}

describe('analítica empresarial de un curso', () => {
  it('cuenta a los miembros de todas las páginas y solo sus matrículas de la organización', async () => {
    const { client, requests } = setup();
    const result = await readBusinessCourseAnalytics(client, organizationId, courseId);
    expect(result?.stats).toMatchObject({ total_assigned: 1, total_enrolled: 1, completed: 1 });
    expect(result?.performance).toMatchObject({ total_reviews: 101, average_rating: 5 });
    expect(result?.engagement_by_user).toMatchObject([{ user_id: 'member-100', progress_percentage: 100 }]);
    expect(result?.dropoff_analysis.dropoff_points).toMatchObject([{ lesson_id: 'lesson-1', dropoff_count: 1 }]);

    const scoped = requests.filter(url =>
      ['/organization_course_assignments', '/user_course_enrollments', '/user_lesson_progress']
        .some(table => url.pathname.endsWith(table)));
    expect(scoped.every(url => url.searchParams.get('organization_id') === 'eq.' + organizationId)).toBe(true);
    const progress = scoped.find(url => url.pathname.endsWith('/user_lesson_progress'));
    expect(progress?.searchParams.get('enrollment_id')).toBe('in.(enrollment-1)');
  });

  it('propaga fallos de lectura de una página de matrículas', async () => {
    const { client } = setup(true);
    await expect(readBusinessCourseAnalytics(client, organizationId, courseId)).rejects
      .toMatchObject({ code: '42501' });
  });


  it('calcula el progreso de empresa con el miembro de la segunda página', async () => {
    const { client, requests } = setup();
    vi.mocked(createServerClient).mockResolvedValue(client as Awaited<ReturnType<typeof createServerClient>>);
    vi.mocked(requireBusiness).mockResolvedValue({ organizationId } as never);
    const response = await getBusinessProgress(new NextRequest('https://academy.example.test/api/empresa/business/progress'),
      { params: Promise.resolve({ orgSlug: 'empresa' }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      stats: {
        total_users: 101, total_courses_assigned: 1, completed_courses: 1,
        average_progress: 100, total_time_spent_hours: 2,
      },
    });
    expect(requests.some(url => url.pathname.endsWith('/user_course_certificates'))).toBe(false);
  });
});
