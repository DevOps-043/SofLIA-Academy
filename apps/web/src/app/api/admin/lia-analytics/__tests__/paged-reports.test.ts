import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/lib/auth/requireAdmin'
import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/supabase/types'
import { GET as getActivities } from '../activities/route'
import { GET as getCourses } from '../courses/route'
import { GET as getHeatmap } from '../heatmap/route'
import { GET as getHourDetail } from '../hour-detail/route'
import { GET as getTopQuestions } from '../top-questions/route'
import { GET as getTopUsers } from '../top-users/route'

vi.mock('@/lib/auth/requireAdmin', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))

function setup(data: unknown[] | Record<string, unknown[]>, failAfterFirstPage = false, options?: { respectIdBatches: boolean }) {
  const requests: URL[] = []
  const fetchPage: typeof fetch = async (input) => {
    const url = new URL(String(input))
    const table = url.pathname.split('/').at(-1) ?? ''
    let rows = Array.isArray(data) ? data : data[table] ?? []
    if (options?.respectIdBatches && (table === 'lia_conversations' || table === 'users')) {
      const key = table === 'lia_conversations' ? 'conversation_id' : 'id'
      const batch = url.searchParams.get(key)?.slice(4, -1).split(',') ?? []
      rows = rows.filter(row => batch.includes(String((row as Record<string, unknown>)[key])))
    }
    requests.push(url)
    const from = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? 100)
    if (failAfterFirstPage && from > 0) {
      return Response.json({ code: '42501', message: 'Permiso denegado' }, { status: 403 })
    }
    return Response.json(rows.slice(from, from + limit))
  }
  const client = createSupabaseClient<Database>('https://db.example.test', 'token-de-prueba', {
    global: { fetch: fetchPage },
  })
  vi.mocked(createClient).mockResolvedValue(client as Awaited<ReturnType<typeof createClient>>)
  return requests
}

const request = () => new NextRequest('https://academy.example.test/api/admin/lia-analytics?period=year')

describe('reportes paginados de LIA', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(requireAdmin).mockResolvedValue({ userId: 'admin-prueba' } as never)
  })

  it('cuenta mensajes de páginas posteriores y conserva su promedio', async () => {
    const requests = setup(Array.from({ length: 101 }, (_, i) => ({
      created_at: '2026-11-29T03:10:00.000Z',
      response_time_ms: i === 100 ? 100 : 0,
    })))
    const response = await getHeatmap(request())
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.totalMessages).toBe(101)
    expect(data.heatmap).toContainEqual({ dayOfWeek: 0, hour: 3, count: 101, avgResponseTime: 1 })
    expect(requests.map(url => url.searchParams.get('offset'))).toEqual(['0', '100', '101'])
  })

  it('acumula completados, abandonos y redirecciones sin perder la última página', async () => {
    setup(Array.from({ length: 101 }, (_, i) => ({
      activity_id: 'actividad-1',
      status: i === 100 ? 'completed' : 'abandoned',
      time_to_complete_seconds: i === 100 ? 60 : null,
      lia_had_to_redirect: i === 100 ? 2 : 0,
    })))
    const response = await getActivities(request())
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.summary).toMatchObject({
      totalActivities: 101, completedActivities: 1, abandonedActivities: 100,
      avgCompletionTimeSeconds: 60, avgRedirections: 0.02,
    })
    expect(data.byActivity[0]).toMatchObject({ total: 101, completed: 1, avgCompletionTimeSeconds: 60 })
  })

  it('conserva totales y usuarios únicos por curso entre páginas', async () => {
    setup(Array.from({ length: 101 }, (_, i) => ({
      course_id: 'curso-1', course_title: 'Curso', module_id: 'modulo-1',
      user_id: i === 100 ? 'usuario-2' : 'usuario-1',
      total_tokens: 2, total_cost_usd: 1, duration_seconds: 60, total_messages: 1,
    })))
    const response = await getCourses(request())
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.courses[0]).toMatchObject({
      totalConversations: 101, uniqueUsers: 2, totalTokens: 202, totalMessages: 101,
    })
  })

  it('agrupa preguntas equivalentes aunque aparezcan en páginas distintas', async () => {
    const requests = setup(Array.from({ length: 101 }, (_, i) => ({
      content: i === 100
        ? '¿Cómo consultar el progreso de un curso en la plataforma?'
        : '¿Cómo consultar el progreso de un curso en Academy?',
      response_time_ms: i === 100 ? 101 : 0,
    })))
    const response = await getTopQuestions(request())
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.totalQuestions).toBe(101)
    expect(data.questions).toHaveLength(1)
    expect(data.questions[0]).toMatchObject({ count: 101, avgResponseTime: 1 })
    expect(requests.every(url => url.searchParams.get('role') === 'eq.user')).toBe(true)
  })

  it('cuenta el uso de páginas posteriores y acota los mensajes al período de sus conversaciones', async () => {
    const requests = setup({
      lia_conversations: [{ conversation_id: 'conv-1', user_id: 'usuario-1', total_messages: 101 }],
      lia_messages: Array.from({ length: 101 }, () => ({
        conversation_id: 'conv-1', content: 'pregunta', role: 'user', tokens_used: 2, cost_usd: 1,
      })),
      users: [{ id: 'usuario-1', display_name: 'Usuario' }],
    })
    const response = await getTopUsers(request())
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.totals).toMatchObject({ totalConversations: 1, totalMessages: 101, totalTokens: 202, totalCost: 101 })
    expect(data.users[0].user.name).toBe('Usuario')
    const messageRequests = requests.filter(url => url.pathname.endsWith('/lia_messages'))
    expect(messageRequests.map(url => url.searchParams.get('offset'))).toEqual(['0', '100', '101'])
    expect(messageRequests.every(url => url.searchParams.getAll('lia_conversations.started_at').length === 2)).toBe(true)
  })


  it('incluye los mensajes y usuarios posteriores a la primera página del detalle por hora', async () => {
    const requests = setup({
      lia_messages: Array.from({ length: 101 }, (_, i) => ({
        message_id: 'mensaje-' + i,
        conversation_id: 'conversacion-' + i,
        role: 'user',
        content: 'Una pregunta sobre el curso',
        created_at: '2026-11-29T03:10:00.000Z',
        tokens_used: 2,
      })),
      lia_conversations: Array.from({ length: 101 }, (_, i) => ({
        conversation_id: 'conversacion-' + i, user_id: 'usuario-' + i, context_type: 'course',
      })),
      users: Array.from({ length: 101 }, (_, i) => ({ id: 'usuario-' + i, display_name: 'Usuario ' + i })),
    }, false, { respectIdBatches: true })
    const response = await getHourDetail(new NextRequest(
      'https://academy.example.test/api/admin/lia-analytics/hour-detail?period=year&dayOfWeek=0&hour=3',
    ))
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.summary).toMatchObject({ totalMessages: 101, uniqueUsers: 101, uniqueConversations: 101, totalTokens: 202 })
    expect(requests.find(url => url.pathname.endsWith('/lia_messages'))?.searchParams.get('order'))
      .toBe('created_at.desc,message_id.asc')
    expect(requests.some(url => url.searchParams.get('conversation_id') === 'in.(conversacion-100)')).toBe(true)
  })

  it('devuelve un error cuando falla una página del reporte', async () => {
    setup([{ activity_id: 'actividad-1', status: 'completed' }], true)
    const response = await getActivities(request())
    expect(response.status).toBe(500)
    expect((await response.json()).success).toBe(false)
  })
})
