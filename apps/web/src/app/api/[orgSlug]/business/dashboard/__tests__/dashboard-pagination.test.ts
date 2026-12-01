import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/supabase/types'
import { GET } from '../progress/route'

vi.mock('@/lib/auth/requireBusiness', () => ({ requireBusiness: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))

const organizationId = '10000000-0000-4000-8000-000000000001'
const foreignOrganizationId = '10000000-0000-4000-8000-000000000002'

function setup(failOnSecondMemberPage = false) {
  const requests: URL[] = []
  const members = Array.from({ length: 101 }, (_, i) => ({ user_id: `member-${i}` }))
  const enrollments = [
    {
      user_id: 'member-100', organization_id: organizationId, course_id: 'course-1',
      overall_progress_percentage: 80, courses: { title: 'Curso propio' },
    },
    {
      user_id: 'member-100', organization_id: foreignOrganizationId, course_id: 'course-2',
      overall_progress_percentage: 100, courses: { title: 'Curso de otra organización' },
    },
  ]
  const fetchPage: typeof fetch = async (input) => {
    const url = new URL(String(input))
    requests.push(url)
    const from = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? 100)
    if (url.pathname.endsWith('/organization_users')) {
      if (failOnSecondMemberPage && from > 0) {
        return Response.json({ code: '42501', message: 'Permiso denegado' }, { status: 403 })
      }
      return Response.json(members.slice(from, from + limit))
    }
    if (url.pathname.endsWith('/user_course_enrollments')) {
      const scope = url.searchParams.get('organization_id')
      const filter = url.searchParams.get('user_id') ?? ''
      return Response.json(enrollments
        .filter(row => (!scope || scope === `eq.${row.organization_id}`) && filter.includes(row.user_id))
        .slice(from, from + limit))
    }
    return Response.json([])
  }
  const client = createSupabaseClient<Database>('https://db.example.test', 'token-de-prueba', {
    global: { fetch: fetchPage },
  })
  vi.mocked(createClient).mockResolvedValue(client as Awaited<ReturnType<typeof createClient>>)
  return requests
}

function request() {
  return GET(
    new NextRequest('https://academy.example.test/api/empresa/business/dashboard/progress'),
    { params: Promise.resolve({ orgSlug: 'empresa' }) },
  )
}

describe('progreso paginado de la organización', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(requireBusiness).mockResolvedValue({ organizationId } as never)
  })

  it('incluye miembros de páginas posteriores y excluye el progreso de otros tenants', async () => {
    const requests = setup()
    const response = await request()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      success: true,
      courses: [{ label: 'Curso propio', progress: 80, students: 1 }],
    })
    const enrollmentRequests = requests.filter(url => url.pathname.endsWith('/user_course_enrollments'))
    expect(enrollmentRequests.length).toBeGreaterThan(1)
    expect(enrollmentRequests.every(url => url.searchParams.get('organization_id') === `eq.${organizationId}`))
      .toBe(true)
  })

  it('devuelve error en lugar de calcular el progreso con una lista parcial', async () => {
    const requests = setup(true)
    expect((await request()).status).toBe(500)
    expect(requests.some(url => url.pathname.endsWith('/user_course_enrollments'))).toBe(false)
  })
})
