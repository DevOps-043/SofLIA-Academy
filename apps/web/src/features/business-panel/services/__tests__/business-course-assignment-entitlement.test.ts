// @vitest-environment node
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/[orgSlug]/business/courses/[id]/assign/route'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/lib/supabase/types'
import { SessionService } from '@/features/auth/services/session.service'
import { CourseDefaultsService } from '@/features/courses/services/course-defaults.server'
import { SubscriptionService } from '../subscription.service'
import { isActivatedOwnHybridCourse } from '../business-course-scope'
import { checkBusinessAssignmentEntitlement, fetchSubscriptionStatus } from '../business-course-subscription-status.server.service'

vi.mock('@/lib/auth/requireBusiness', () => ({ requireBusiness: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/features/auth/services/session.service', () => ({ SessionService: { getCurrentUser: vi.fn() } }))
vi.mock('@/features/courses/services/course-defaults.server', () => ({ CourseDefaultsService: { assignCourseToUsers: vi.fn() } }))
vi.mock('@/features/business-panel/services/subscription.service', () => ({ SubscriptionService: { hasActiveSubscription: vi.fn(), canOrganizationPurchaseCourse: vi.fn() } }))

const organizationId = '34000000-0000-4000-8000-000000000001'
const otherOrganizationId = '34000000-0000-4000-8000-000000000002'
const userId = '34000000-0000-4000-8000-000000000003'
const learnerId = '34000000-0000-4000-8000-000000000004'
const course = {
  id: '34000000-0000-4000-8000-000000000005', title: 'Taller propio',
  hybrid_organization_id: organizationId, hybrid_activated_at: '2026-12-18T12:00:00Z',
  is_active: true, approval_status: 'approved',
}
const commercial = { ...course, id: '34000000-0000-4000-8000-000000000006', hybrid_organization_id: null, hybrid_activated_at: null }
type FixtureCourse = Omit<typeof course, 'hybrid_organization_id' | 'hybrid_activated_at'> & {
  hybrid_organization_id: string | null
  hybrid_activated_at: string | null
}

function setup(courseRow: FixtureCourse = course, purchasedIds: string[] = [], member = true) {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    const table = url.pathname.split('/').at(-1)
    const offset = Number(url.searchParams.get('offset') ?? 0)
    if (table === 'courses') {
      expect(url.searchParams.get('or')).toContain(organizationId)
      expect(url.searchParams.get('is_active')).toBe('eq.true')
      if (courseRow.hybrid_organization_id && courseRow.hybrid_organization_id !== organizationId) {
        return Response.json({ code: 'PGRST116', message: 'Sin filas' }, { status: 406 })
      }
      return Response.json(courseRow)
    }
    if (table === 'organization_users') {
      expect(url.searchParams.get('organization_id')).toBe(`eq.${organizationId}`)
      return Response.json(offset === 0 && member ? [{ user_id: learnerId }] : [])
    }
    if (table === 'organization_course_purchases') {
      expect(url.searchParams.get('organization_id')).toBe(`eq.${organizationId}`)
      expect(url.searchParams.get('course_id')).not.toContain(course.id)
      return Response.json(offset === 0 ? purchasedIds.map(course_id => ({ course_id })) : [])
    }
    throw new Error(`Consulta inesperada: ${table}`)
  })
  const db = createClient<Database>('https://academy.example.test', 'credencial-sintetica', { global: { fetch: fetcher } })
  vi.mocked(createAdminClient).mockReturnValue(db)
  return { db, fetcher }
}

function assign(courseId = course.id) {
  return POST(new NextRequest('https://academy.example.test/api/pulsehub/business/courses/' + courseId + '/assign', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user_ids: [learnerId] }),
  }), { params: Promise.resolve({ orgSlug: 'pulsehub', id: courseId }) })
}

describe('asignación de cursos propios activados', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(requireBusiness).mockResolvedValue({ organizationId, userId, isOrgAdmin: true } as never)
    vi.mocked(SessionService.getCurrentUser).mockResolvedValue({ id: userId } as never)
    vi.mocked(SubscriptionService.hasActiveSubscription).mockResolvedValue(false)
    vi.mocked(CourseDefaultsService.assignCourseToUsers).mockResolvedValue({ assigned: 1, existing: 0, createdAssignments: [{ id: 'qa', user_id: learnerId }] } as never)
  })

  it('autoriza la ficha y el endpoint real de asignación sin consultar compras ni membresía comercial', async () => {
    const { db, fetcher } = setup()
    expect(await fetchSubscriptionStatus(db, userId, organizationId, course.id, isActivatedOwnHybridCourse(course, organizationId)))
      .toMatchObject({ can_assign: true, is_own_hybrid_course: true, is_organization_purchased: false })
    expect((await assign()).status).toBe(200)
    expect(SubscriptionService.hasActiveSubscription).not.toHaveBeenCalled()
    expect(fetcher.mock.calls.every(([url]) => !String(url).includes('organization_course_purchases'))).toBe(true)
    expect(CourseDefaultsService.assignCourseToUsers).toHaveBeenCalledWith(expect.objectContaining({ organizationId, courseId: course.id, userIds: [learnerId] }))
  })

  it('rechaza un curso sin activar o de otra organización y usuarios ajenos sin crear asignaciones', async () => {
    const { db } = setup()
    for (const invalid of [{ ...course, hybrid_activated_at: null }, { ...course, is_active: false }, { ...course, approval_status: 'pending' }, { ...course, hybrid_organization_id: otherOrganizationId }]) {
      expect(await checkBusinessAssignmentEntitlement(db, userId, organizationId, [invalid])).toBe('course_unavailable')
    }
    setup({ ...course, hybrid_activated_at: null })
    expect((await assign()).status).toBe(404)
    setup({ ...course, hybrid_organization_id: otherOrganizationId })
    expect((await assign()).status).toBe(404)
    setup(course, [], false)
    expect((await assign()).status).toBe(400)
    expect(CourseDefaultsService.assignCourseToUsers).not.toHaveBeenCalled()
  })

  it('la excepción comercial no autoriza al usuario que no administra la organización', async () => {
    const { fetcher } = setup()
    vi.mocked(requireBusiness).mockResolvedValue({ organizationId, userId, isOrgAdmin: false } as never)
    expect((await assign()).status).toBe(403)
    expect(fetcher).not.toHaveBeenCalled()
    expect(CourseDefaultsService.assignCourseToUsers).not.toHaveBeenCalled()
  })

  it('conserva el control comercial en solicitudes de catálogo global e híbridas mixtas', async () => {
    const { db } = setup(commercial)
    expect((await assign(commercial.id)).status).toBe(403)
    expect(await checkBusinessAssignmentEntitlement(db, userId, organizationId, [course, commercial])).toBe('subscription_required')
    vi.mocked(SubscriptionService.hasActiveSubscription).mockResolvedValue(true)
    expect(await checkBusinessAssignmentEntitlement(db, userId, organizationId, [course, commercial])).toBe('purchase_required')
    const purchased = setup(commercial, [commercial.id])
    expect(await checkBusinessAssignmentEntitlement(purchased.db, userId, organizationId, [course, commercial])).toBe('allowed')
  })
})
