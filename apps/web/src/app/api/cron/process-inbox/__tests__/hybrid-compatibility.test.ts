// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ create: vi.fn(), instructor: vi.fn() }));
vi.mock('@/lib/courseImport', () => ({ createAdminSupabase: mocks.create, resolveInstructorFromPayload: mocks.instructor }));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));
import { GET } from '../route';

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it('el cron no registra un v2 como staging legacy ni resuelve un instructor de respaldo', async () => {
  vi.stubEnv('CRON_SECRET', 'synthetic-test-secret');
  const payload = JSON.parse(readFileSync(resolve(process.cwd(), 'src/lib/course-import/contracts/fixtures/hybrid-route-v2.json'), 'utf8'));
  const updates: unknown[] = [];
  const from = vi.fn((table: string) => {
    expect(table).toBe('courseengine_inbox');
    return {
      select: () => ({ eq: () => ({ limit: async () => ({ data: [{ course_slug: 'synthetic-hybrid', payload }], error: null }) }) }),
      update: (change: unknown) => { updates.push(change); return { eq: async () => ({ error: null }) }; },
    };
  });
  mocks.create.mockReturnValue({ from });
  const response = await GET(new Request('http://localhost/api/cron/process-inbox', { headers: { authorization: 'Bearer synthetic-test-secret' } }));
  const result = await response.json();
  expect(result).toMatchObject({ processed: 0, errors: 1 });
  expect(result.details[0].error).toBe('COURSE_IMPORT_V2_REQUIRES_ATOMIC_APPROVAL');
  expect(updates).toEqual([expect.objectContaining({ status: 'error' })]);
  expect(mocks.instructor).not.toHaveBeenCalled();
});
