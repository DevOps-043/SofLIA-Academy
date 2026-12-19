import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { GET as listAssignments } from '@/app/api/business/hierarchy/courses/assignments/route'
import { SubscriptionService } from '@/features/business-panel/services/subscription.service'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient as createServerClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/supabase/types'

import { POST as assignCourses } from '../route'

vi.mock('@/lib/auth/requireBusiness', () => ({ requireBusiness: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/features/business-panel/services/subscription.service', () => ({
  SubscriptionService: { hasActiveSubscription: vi.fn() },
}))

const organizationId = '30000000-0000-4000-8000-000000000001'
const nodeId = '30000000-0000-4000-8000-000000000002'
const courseId = '30000000-0000-4000-8000-000000000003'
const members = Array.from({ length: 101 }, (_, i) => ({ user_id: 'member-' + i }))

function setup(failEnrollmentPage = false, ownHybrid = false) {
  const requests: URL[] = []
  const writes: Array<{ table: string; body: unknown }> = []
  const fetchPage: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const table = url.pathname.split('/').at(-1) ?? ''
    requests.push(url)
    if (init?.method === 'POST') {
      writes.push({ table, body: JSON.parse(String(init.body)) })
      return new Response(null, { status: 201 })
    }
    const query = url.searchParams
    const offset = Number(query.get('offset') ?? 0)
    const limit = Number(query.get('limit') ?? 100)
    switch (table) {
      case 'organization_nodes':
        return Response.json({ id: nodeId, name: 'Equipo', type: 'team' })
      case 'organization_node_users':
        return Response.json(members.slice(offset, offset + limit))
      case 'organization_course_purchases':
        return Response.json(offset === 0 ? [{ course_id: courseId }] : [])
      case 'courses':
        return Response.json(offset === 0 ? [{ id: courseId, title: 'Curso', hybrid_organization_id: ownHybrid ? organizationId : null,
          hybrid_activated_at: ownHybrid ? '2026-12-18T12:00:00Z' : null, is_active: true, approval_status: 'approved' }] : [])
      case 'user_course_enrollments':
        if (failEnrollmentPage && offset > 0) {
          return Response.json({ code: '42501', message: 'Lectura de matrículas fallida' }, { status: 400 })
        }
        return Response.json(query.get('user_id') === 'in.(member-100)' && offset === 0 ? [members[100]] : [])
      case 'hierarchy_course_assignments':
        return Response.json([], { headers: { 'content-range': '100-100/350' } })
      default:
        return Response.json([])
    }
  }
  const client = createClient<Database>('https://db.example.test', 'token-de-prueba', { global: { fetch: fetchPage } })
  vi.mocked(createAdminClient).mockReturnValue(client)
  vi.mocked(createServerClient).mockResolvedValue(client as Awaited<ReturnType<typeof createServerClient>>)
  return { requests, writes }
}

function requestAssignment() {
  return assignCourses(new NextRequest('https://academy.example.test/api/empresa/business/hierarchy/courses/assign', {
    method: 'POST',
    body: JSON.stringify({ entity_id: nodeId, course_ids: [courseId] }),
    headers: { 'content-type': 'application/json' },
  }), { params: Promise.resolve({ orgSlug: 'empresa' }) })
}

describe('asignaciones jerárquicas paginadas', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(requireBusiness).mockResolvedValue({ organizationId, userId: 'admin-1', isOrgAdmin: true } as never)
    vi.mocked(SubscriptionService.hasActiveSubscription).mockResolvedValue(true)
  })

  it('incluye al miembro posterior a la primera página y conserva su matrícula existente', async () => {
    const { requests, writes } = setup()
    const response = await requestAssignment()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: { total_users: 101 } })
    expect(writes.find(write => write.table === 'organization_course_assignments')?.body).toHaveLength(101)
    const enrollments = writes.find(write => write.table === 'user_course_enrollments')?.body
    expect(enrollments).toHaveLength(100)
    expect(enrollments).not.toContainEqual(expect.objectContaining({ user_id: 'member-100' }))
    expect(requests.filter(url => url.pathname.endsWith('/user_course_enrollments') && url.searchParams.has('select'))
      .every(url => url.searchParams.get('organization_id') === 'eq.' + organizationId)).toBe(true)
  })

  it('interrumpe la asignación antes de escribir si falla una página de matrículas', async () => {
    const { writes } = setup(true)
    expect((await requestAssignment()).status).toBe(500)
    expect(writes).toEqual([])
  })

  it('asigna a la estructura un taller propio activo sin membresía ni compra', async () => {
    vi.mocked(SubscriptionService.hasActiveSubscription).mockResolvedValue(false)
    const { requests, writes } = setup(false, true)
    expect((await requestAssignment()).status).toBe(200)
    expect(SubscriptionService.hasActiveSubscription).not.toHaveBeenCalled()
    expect(requests.some(url => url.pathname.endsWith('/organization_course_purchases'))).toBe(false)
    expect(writes.find(write => write.table === 'organization_course_assignments')?.body).toHaveLength(101)
  })

  it('filtra la entidad en la consulta paginada y conserva el conteo total', async () => {
    const { requests } = setup()
    const response = await listAssignments(new NextRequest(
      'https://academy.example.test/api/business/hierarchy/courses/assignments?entity_type=region&entity_id=' + nodeId +
      '&limit=500&offset=100',
    ))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ pagination: { limit: 100, offset: 100, total: 350 } })
    expect(requests).toHaveLength(1)
    const query = requests[0].searchParams
    expect(query.get('select')).toContain('entity_match:region_course_assignments!inner()')
    expect(query.get('entity_match.region_id')).toBe('eq.' + nodeId)
    expect(query.get('organization_id')).toBe('eq.' + organizationId)
    expect(query.get('order')).toBe('created_at.desc,id.asc')
  })
})
