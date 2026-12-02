import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionService } from '@/features/auth/services/session.service'
import { createAdminClient } from '@/lib/supabase/admin'
import { GET } from '../route'

vi.mock('@/features/auth/services/session.service', () => ({
  SessionService: { getCurrentUser: vi.fn() },
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/security/security-events', () => ({ recordSecurityEvent: vi.fn() }))
vi.mock('@/app/api/lia/chat/lia-report-workflow.service', () => ({
  stripBugReportTokens: (content: string) => content,
}))
vi.mock('@/app/api/lia/chat/superadmin/actions/confirmation-token', () => ({
  stripActionInternalContent: (content: string) => content,
}))

const userId = 'usuario-prueba'

function installDatabase(failureOnSecondPage = false) {
  const requests: URL[] = []
  const fetchPage: typeof fetch = async (input) => {
    const url = new URL(String(input))
    requests.push(url)
    const table = url.pathname.split('/').at(-1)
    const from = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? 100)
    if (table === 'user_lesson_progress' && failureOnSecondPage && from === 100) {
      return Response.json({ code: '42501', message: 'Permiso denegado' }, { status: 403 })
    }

    if (table === 'users') return Response.json([{ id: userId }])
    if (table === 'user_lesson_progress') {
      const progress = Array.from({ length: 101 }, (_, index) => ({ progress_id: String(index) }))
      return Response.json(progress.slice(from, from + limit))
    }
    return Response.json([])
  }
  vi.mocked(createAdminClient).mockReturnValue(
    createClient('https://db.example.test', 'token-de-prueba', { global: { fetch: fetchPage } }) as
      ReturnType<typeof createAdminClient>,
  )
  return requests
}

describe('exportación del perfil por páginas', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(SessionService.getCurrentUser).mockResolvedValue({
      id: userId,
      platform_role: 'Business',
    } as never)
  })

  it('exporta toda la colección y restringe los mensajes al usuario autenticado', async () => {
    const requests = installDatabase()
    const response = await GET()
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload.learning.lessonProgress).toHaveLength(101)
    expect(payload.learning.lessonProgress.at(-1)).toEqual({ progress_id: '100' })
    expect(response.headers.get('Cache-Control')).toContain('private')
    const progressRequests = requests.filter(url => url.pathname.endsWith('/user_lesson_progress'))
    expect(progressRequests.map(url => url.searchParams.get('offset'))).toEqual(['0', '100', '101'])
    expect(progressRequests.every(url => url.searchParams.get('user_id') === `eq.${userId}`)).toBe(true)
    const messageRequest = requests.find(url => url.pathname.endsWith('/lia_messages'))
    expect(messageRequest?.searchParams.get('lia_conversations.user_id')).toBe(`eq.${userId}`)
    expect(messageRequest?.searchParams.get('select')).toContain('lia_conversations!inner()')
  })

  it('devuelve un error si falla una página intermedia del historial', async () => {
    installDatabase(true)
    const response = await GET()
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'No se pudo exportar el perfil' })
  })
})
