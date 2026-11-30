import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from '@/lib/supabase/types'
import { listPendingBusinessJoinRequests } from '../business-join-requests.server'
import { listAvailableHierarchyUsers, searchActiveHierarchyUsers } from '../business-hierarchy-users.server'

function database(tables: Record<string, unknown[]>) {
  const requests: URL[] = []
  const fetchPage: typeof fetch = async (input) => {
    const url = new URL(String(input))
    requests.push(url)
    const table = url.pathname.split('/').at(-1) ?? ''
    const from = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? 100)
    return Response.json((tables[table] ?? []).slice(from, from + limit))
  }
  const client = createClient<Database>('https://db.example.test', 'token-de-prueba', {
    global: { fetch: fetchPage },
  })
  return { client, requests }
}

describe('paginación del directorio de empresa', () => {
  it('conserva las solicitudes pendientes y sus perfiles de solicitante entre páginas', async () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({
      id: String(i), user: i === 100 ? null : { id: `u-${i}` },
    }))
    const { client, requests } = database({ organization_join_requests: rows })
    const { data, error } = await listPendingBusinessJoinRequests(client, 'empresa-prueba')

    expect(error).toBeNull()
    expect(data).toEqual(rows)
    expect(requests.map(url => url.searchParams.get('offset'))).toEqual(['0', '100', '101'])
    expect(requests.every(url => url.searchParams.get('organization_id') === 'eq.empresa-prueba')).toBe(true)
    expect(requests.every(url => url.searchParams.get('status') === 'eq.pending')).toBe(true)
  })

  it('excluye integrantes que aparecen después de la primera página del nodo', async () => {
    const users = Array.from({ length: 103 }, (_, i) => ({ id: `u-${i}` }))
    const { client, requests } = database({
      organization_nodes: [{ id: 'nodo-prueba' }],
      organization_node_users: users.slice(0, 101).map(row => ({ user_id: row.id })),
      users,
    })

    expect(await listAvailableHierarchyUsers(client, 'empresa-prueba', 'nodo-prueba', '', false))
      .toEqual(users.slice(101))
    const userRequests = requests.filter(url => url.pathname.endsWith('/users'))
    expect(userRequests.every(url => url.searchParams.get('memberships.organization_id') === 'eq.empresa-prueba'))
      .toBe(true)
    expect(userRequests.every(url => url.searchParams.get('memberships.status') === 'eq.active')).toBe(true)
    expect(requests[0].searchParams.get('organization_id')).toBe('eq.empresa-prueba')
  })

  it('devuelve sin consultar perfiles cuando el nodo no pertenece a la organización', async () => {
    const { client, requests } = database({})
    expect(await listAvailableHierarchyUsers(client, 'empresa-prueba', 'nodo-ajeno', '', false)).toBeNull()
    expect(requests.map(url => url.pathname)).toEqual(['/rest/v1/organization_nodes'])
  })

  it('limita la búsqueda y aplica el texto directamente sobre los perfiles de la organización', async () => {
    const { client, requests } = database({ users: [] })
    const { error } = await searchActiveHierarchyUsers(client, 'empresa-prueba', 'Alba')
    expect(error).toBeNull()
    expect(requests[0].searchParams.get('limit')).toBe('100')
    expect(requests[0].searchParams.get('or')).toContain('first_name.ilike.%Alba%')
    expect(requests[0].searchParams.get('memberships.organization_id')).toBe('eq.empresa-prueba')
  })
})
