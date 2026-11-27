// @vitest-environment node
import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { fetchCourseRow } from '../business-course-content-query.server.service'
import { businessCourseScope } from '../business-course-scope'
import type { BusinessCourseDetailSupabaseClient } from '../business-course-detail.server.types'

const organizationId = '34000000-0000-4000-8000-000000000001'
const courseId = '34000000-0000-4000-8000-000000000005'

it('consulta el detalle por ID, ámbito y estado en una sola petición', async () => {
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    expect(url.searchParams.get('id')).toBe(`eq.${courseId}`)
    expect(url.searchParams.get('is_active')).toBe('eq.true')
    expect(url.searchParams.getAll('or')).toEqual([
      `(hybrid_organization_id.is.null,hybrid_organization_id.eq.${organizationId})`,
      '(approval_status.eq.approved,approval_status.is.null)',
    ])
    return Response.json([])
  })
  const client = createClient('https://academy.example.test', 'credencial-sintetica', { global: { fetch } })
  const result = await fetchCourseRow(client as unknown as BusinessCourseDetailSupabaseClient, courseId, organizationId)
  expect(result.error).toBeNull()
  expect(result.data).toBeNull()
  expect(fetch).toHaveBeenCalledOnce()
})

it('un catálogo sin organización solo consulta cursos globales', () => {
  expect(businessCourseScope(null)).toBe('hybrid_organization_id.is.null')
  expect(() => businessCourseScope('invalido')).toThrow('Organización de catálogo inválida')
})
