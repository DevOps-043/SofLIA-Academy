// @vitest-environment node
import { expect, it, vi } from 'vitest'
import fixture from '@/lib/course-import/contracts/fixtures/hybrid-package-v2.json'

const createServiceClient = vi.hoisted(() => vi.fn())
vi.mock('../course-import/api-key', () => ({ validateCourseImportApiKey: () => null }))
vi.mock('../course-import/service-client', () => ({ createServiceClient, rollbackImportedCourse: vi.fn() }))
vi.mock('../course-import/resolve-instructor', () => ({ resolveImportedCourseInstructorId: vi.fn() }))

import { POST } from '../route'

it('rechaza v2 y metadatos híbridos antes de importar directamente', async () => {
  for (const [publication, expected] of [
    [fixture, 'COURSE_IMPORT_V2_REQUIRES_ATOMIC_APPROVAL'],
    [{ ...fixture, source: { ...fixture.source, version: '1.0' } }, 'COURSE_IMPORT_LEGACY_DELIVERY_NOT_SUPPORTED'],
  ] as const) {
    const response = await POST(new Request('https://academy.example.test/api/courses/import', {
      method: 'POST', body: JSON.stringify(publication),
    }))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: expected })
  }
  expect(createServiceClient).not.toHaveBeenCalled()
})
