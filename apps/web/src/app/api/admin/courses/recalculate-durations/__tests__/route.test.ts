import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/lib/auth/requireAdmin'
import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/supabase/types'
import { POST } from '../route'

vi.mock('@/lib/auth/requireAdmin', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))

function setup(failureOnSecondPage = false) {
  const writes: { table: string; values: Record<string, unknown> }[] = []
  const tables: Record<string, unknown[]> = {
    course_modules: [{ module_id: 'module-1', course_id: 'course-1' }],
    course_lessons: Array.from({ length: 101 }, (_, index) => ({
      lesson_id: `lesson-${index}`, module_id: 'module-1', duration_seconds: 60,
    })),
  }
  const fetchPage: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const table = url.pathname.split('/').at(-1) ?? ''
    if (init?.method === 'PATCH') {
      writes.push({ table, values: JSON.parse(String(init.body)) })
      return new Response(null, { status: 204 })
    }
    const from = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? 100)
    if (failureOnSecondPage && table === 'course_lessons' && from === 100) {
      return Response.json({ code: '42501', message: 'Permiso denegado' }, { status: 403 })
    }
    return Response.json((tables[table] ?? []).slice(from, from + limit))
  }
  const client = createSupabaseClient<Database>('https://db.example.test', 'token-de-prueba', {
    global: { fetch: fetchPage },
  })
  vi.mocked(createClient).mockResolvedValue(client as Awaited<ReturnType<typeof createClient>>)
  return writes
}

function request() {
  return new NextRequest('https://academy.example.test/api/admin/courses/recalculate-durations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ courseId: 'course-1' }),
  })
}

describe('recálculo paginado de duraciones', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(requireAdmin).mockResolvedValue({ userId: 'admin-prueba' } as never)
  })

  it('incluye las lecciones de páginas posteriores en las duraciones guardadas', async () => {
    const writes = setup()
    const response = await POST(request(), undefined)
    expect(response.status).toBe(200)
    expect(writes).toEqual([
      { table: 'course_modules', values: expect.objectContaining({ module_duration_minutes: 101 }) },
      { table: 'courses', values: expect.objectContaining({ duration_total_minutes: 101 }) },
    ])
  })

  it('no escribe duraciones cuando no puede comprobar todas las lecciones', async () => {
    const writes = setup(true)
    const response = await POST(request(), undefined)
    expect(response.status).toBe(500)
    expect(writes).toEqual([])
  })
})
