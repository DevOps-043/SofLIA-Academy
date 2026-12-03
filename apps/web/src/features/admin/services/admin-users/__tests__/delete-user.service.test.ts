import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hashSubjectId } from '@/lib/privacy/subject-hash.server'
import { createAdminClient } from '../client'
import { deleteAdminUser } from '../delete-user.service'

vi.mock('../client', () => ({ createAdminClient: vi.fn() }))

const targetId = 'usuario-de-prueba'
const actorId = 'admin-de-prueba'

function mockRead(result: { data: { id: string } | null; error: unknown }) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    contains: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(result),
  }
  return query
}

function mockDatabase({ profile = true, pending = false, completed = false, profileError = null }:
  { profile?: boolean; pending?: boolean; completed?: boolean; profileError?: Error | null } = {}) {
  const users = mockRead({ data: profile ? { id: targetId } : null, error: profileError })
  const pendingRequest = mockRead({ data: pending ? { id: 'pendiente' } : null, error: null })
  const completedRequest = mockRead({ data: completed ? { id: 'completada' } : null, error: null })
  const insert = vi.fn().mockResolvedValue({ error: null })
  const from = vi.fn().mockReturnValueOnce(users).mockReturnValueOnce(pendingRequest)
  from.mockReturnValueOnce(profile ? { insert } : completedRequest)
  vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>)
  return { users, pendingRequest, completedRequest, insert, from }
}

describe('baja global desde el directorio administrativo', () => {
  beforeEach(() => vi.resetAllMocks())

  it('encola una baja para un perfil existente leído con el cliente administrativo', async () => {
    const { users, from, insert } = mockDatabase()

    await expect(deleteAdminUser(targetId, actorId)).resolves.toBe('pending')
    expect(from).toHaveBeenNthCalledWith(1, 'users')
    expect(users.eq).toHaveBeenCalledWith('id', targetId)
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ subject_user_id: targetId }))
  })

  it('conserva la solicitud pendiente cuando el perfil ya se retiró', async () => {
    const { pendingRequest, insert } = mockDatabase({ profile: false, pending: true })

    await expect(deleteAdminUser(targetId, actorId)).resolves.toBe('pending')
    expect(pendingRequest.eq).toHaveBeenCalledWith('status', 'pending')
    expect(insert).not.toHaveBeenCalled()
  })

  it.each([
    { completed: true, expected: 'completed' },
    { completed: false, expected: 'not_found' },
  ])('resuelve un perfil ausente como $expected según el registro de privacidad', async ({ completed, expected }) => {
    const { completedRequest, insert } = mockDatabase({ profile: false, completed })

    await expect(deleteAdminUser(targetId, actorId)).resolves.toBe(expected)
    expect(completedRequest.eq).toHaveBeenCalledWith('status', 'completed')
    expect(completedRequest.contains).toHaveBeenCalledWith('metadata', {
      subjectIdHash: hashSubjectId(targetId),
    })
    expect(insert).not.toHaveBeenCalled()
  })

  it('propaga los fallos de lectura sin confundirlos con una cuenta ausente', async () => {
    const profileError = new Error('El servicio de datos no está disponible')
    const { from } = mockDatabase({ profile: false, profileError })

    await expect(deleteAdminUser(targetId, actorId)).rejects.toThrow(profileError)
    expect(from).toHaveBeenCalledTimes(1)
  })

  it('reconoce una baja completada mientras se intentaba encolar la misma cuenta', async () => {
    const { from, insert } = mockDatabase()
    insert.mockResolvedValue({ error: { code: '23503' } })
    from.mockReturnValueOnce(mockRead({ data: null, error: null }))
    from.mockReturnValueOnce(mockRead({ data: null, error: null }))
    from.mockReturnValueOnce(mockRead({ data: { id: 'completada' }, error: null }))

    await expect(deleteAdminUser(targetId, actorId)).resolves.toBe('completed')
    expect(insert).toHaveBeenCalledTimes(1)
  })
})
