// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ user: vi.fn(), create: vi.fn(), instructor: vi.fn(), insert: vi.fn(), update: vi.fn(), revalidate: vi.fn() }));
vi.mock('@/features/auth/services/session.service', () => ({ SessionService: { getCurrentUser: mocks.user } }));
vi.mock('@/lib/courseImport', () => ({ createAdminSupabase: mocks.create, resolveInstructorFromPayload: mocks.instructor, createNewCourseFromPayload: mocks.insert, updateExistingCourseFromPayload: mocks.update }));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));
import { approveCourseReview } from '../approve-course.service';

afterEach(() => vi.clearAllMocks());

it('aprobar un staging v2 no usa mutaciones legacy ni lo marca como publicado', async () => {
  const payload = JSON.parse(readFileSync(resolve(process.cwd(), 'src/lib/course-import/contracts/fixtures/hybrid-route-v2.json'), 'utf8'));
  mocks.user.mockResolvedValue({ id: 'admin-sintetico' });
  const from = vi.fn((table: string) => {
    expect(table).toBe('courses_staging');
    return { select: () => ({ eq: () => ({ single: async () => ({ data: { payload, is_update: false }, error: null }) }) }) };
  });
  mocks.create.mockReturnValue({ from });
  expect(await approveCourseReview('staging-sintetico')).toBe(false);
  expect(from).toHaveBeenCalledTimes(1);
  for (const effect of [mocks.instructor, mocks.insert, mocks.update, mocks.revalidate]) expect(effect).not.toHaveBeenCalled();
});
