import { createClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/lib/auth/requireAdmin'
import { cacheSet } from '@/lib/cache/ttlCache'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/lib/supabase/types'
import { GET as getOverview } from '../overview/route'
import { GET as getEngagement } from '../engagement/route'

vi.mock('@/lib/auth/requireAdmin', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/cache/ttlCache', () => ({ cacheGet: vi.fn(), cacheSet: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))

function setup(failOnSecondPage = false) {
  const requests: URL[] = []
  const olderActivity = { user_id: 'returning', progress_date: '2026-10-19' }
  const dailyActivity = [
    ...Array.from({ length: 100 }, () => olderActivity),
    { user_id: 'another', progress_date: '2026-10-20' },
    { user_id: 'weekly-return', progress_date: '2026-11-22' },
    { user_id: 'weekly-return', progress_date: '2026-11-29' },
  ]
  const fetchPage: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    requests.push(url)
    const table = url.pathname.split('/').at(-1)
    if (url.pathname.includes('/rpc/')) {
      return Response.json({ code: 'PGRST202', message: 'RPC no disponible' }, { status: 404 })
    }
    if (init?.method === 'HEAD') {
      const count = url.searchParams.has('enrollment_status') ? 150
        : url.searchParams.has('overall_progress_percentage') ? 110 : 200
      return new Response(null, { headers: { 'Content-Range': `*/${count}` } })
    }
    const from = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? 100)
    const select = url.searchParams.get('select')
    if (table === 'daily_progress' && select === 'study_minutes') {
      if (failOnSecondPage && from > 0) {
        return Response.json({ code: '42501', message: 'Permiso denegado' }, { status: 403 })
      }
      const study = Array.from({ length: 101 }, (_, i) => ({ study_minutes: i === 100 ? 20 : 1 }))
      return Response.json(study.slice(from, from + limit))
    }
    if (table === 'daily_progress' && select === 'user_id,progress_date') {
      return Response.json(dailyActivity.slice(from, from + limit))
    }
    return Response.json([])
  }
  const client = createClient<Database>('https://db.example.test', 'token-de-prueba', {
    global: { fetch: fetchPage },
  })
  vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)
  return requests
}

describe('panel de administración sin RPC disponible', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
    vi.mocked(requireAdmin).mockResolvedValue({ userId: 'admin-prueba' } as never)
  })

  afterEach(() => vi.useRealTimers())

  it('usa conteos exactos y conserva los minutos que llegan en la segunda página', async () => {
    const requests = setup()
    const response = await getOverview()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ completionRate: 75, studyHoursMonth: 2 })
    expect(requests.map(url => url.pathname)).not.toContain('/rest/v1/user_lesson_progress')
    expect(cacheSet).toHaveBeenCalledOnce()
  })

  it('no pone en caché cifras incompletas cuando falla una página', async () => {
    setup(true)
    expect((await getOverview()).status).toBe(500)
    expect(cacheSet).not.toHaveBeenCalled()
  })

  it('cuenta usuarios distintos en semanas anteriores a la semana pasada', async () => {
    const requests = setup()
    const response = await getEngagement()
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.weeklyReturn).toBe(100)
    expect(result.newVsRecurring).toContainEqual({ week: '2026-10-18', new: 0, recurring: 2 })
    expect(requests.some(url => url.searchParams.get('progress_date') === 'gte.2026-10-11')).toBe(true)
  })
})
