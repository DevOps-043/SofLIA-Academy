import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { createAdminClient as createAdminClientType } from '@/lib/supabase/admin'

vi.mock('server-only', () => ({}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(),
}))

vi.mock('@/lib/security/security-audit-log', () => ({
  writeSecurityAuditLog: vi.fn(),
}))

import { createAdminClient } from '@/lib/supabase/admin'
import { writeSecurityAuditLog } from '@/lib/security/security-audit-log'
import { processDuePrivacyDeletions } from '../deletion-processor'

type SupabaseAdminClient = ReturnType<typeof createAdminClientType>
type ViMock = ReturnType<typeof vi.fn>

type PrivacyDeletionRequestFixture = {
  id: string
  metadata: Record<string, unknown> | null
  requested_at: string
  scheduled_deletion_at: string
  subject_user_id: string
  user_id: string | null
}

type DueRequestsChain = {
  eq: ViMock
  limit: ViMock
  lte: ViMock
  order: ViMock
  select: ViMock
}

type UpdateChain = {
  eq: ViMock
  update: ViMock
  select: ViMock
  maybeSingle: ViMock
}

type UpsertTable = {
  upsert: ViMock
}

const dueRequest: PrivacyDeletionRequestFixture = {
  id: 'request-1',
  metadata: null,
  requested_at: '2026-04-18T10:00:00.000Z',
  scheduled_deletion_at: '2026-05-18T10:00:00.000Z',
  subject_user_id: 'user-1',
  user_id: 'user-1',
}

describe('processDuePrivacyDeletions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.PRIVACY_TOMBSTONE_SECRET = 'test-privacy-secret'
  })

  it('deletes due users and stores only a hashed tombstone', async () => {
    const dueRequestsChain = createDueRequestsChain([dueRequest])
    const completedUpdateChain = createUpdateChain()
    const tombstoneTable = createUpsertTable()
    const rpc = vi.fn(async () => ({ data: null, error: null }))
    const deleteUser = vi.fn(async () => ({ error: null }))
    const getUserById = vi.fn(async () => ({
      data: { user: null }, error: { status: 404, code: 'user_not_found' },
    }))

    mockAdminClients(
      clientWithTable(dueRequestsChain),
      { rpc, auth: { admin: { deleteUser, getUserById } } } as unknown as SupabaseAdminClient,
      clientWithTable(tombstoneTable),
      clientWithTable(completedUpdateChain),
    )

    const result = await processDuePrivacyDeletions(
      new Date('2026-05-18T10:01:00.000Z'),
    )

    expect(result).toEqual({ completed: 1, errors: [], scanned: 1 })
    expect(rpc).toHaveBeenCalledWith('erase_academy_user_data', {
      target_user_id: 'user-1',
    })
    expect(deleteUser).toHaveBeenCalledWith('user-1')
    expect(getUserById).toHaveBeenCalledWith('user-1')
    expect(completedUpdateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        completed_at: '2026-05-18T10:01:00.000Z',
        status: 'completed',
        subject_user_id: null,
        user_id: null,
      }),
    )
    expect(tombstoneTable.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        original_request_id: 'request-1',
        subject_id_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
      { onConflict: 'original_request_id' },
    )
    expect(writeSecurityAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'privacy-deletion-completed',
        actorId: null,
        result: 'success',
      }),
    )
  })

  it('mantiene la baja pendiente si Auth todavía devuelve la identidad', async () => {
    const failureUpdate = createUpdateChain()
    const auth = {
      deleteUser: vi.fn(async () => ({ error: null })),
      getUserById: vi.fn(async () => ({ data: { user: { id: dueRequest.subject_user_id } }, error: null })),
    }
    mockAdminClients(
      clientWithTable(createDueRequestsChain([dueRequest])),
      { rpc: vi.fn(async () => ({ error: null })), auth: { admin: auth } } as unknown as SupabaseAdminClient,
      clientWithTable(failureUpdate),
    )

    const result = await processDuePrivacyDeletions(new Date('2026-05-18T10:01:00.000Z'))

    expect(result.completed).toBe(0)
    expect(result.errors).toEqual([{ requestId: 'request-1', message: 'AUTH_DELETE_UNVERIFIED' }])
    expect(failureUpdate.update).toHaveBeenCalledWith(expect.objectContaining({
      next_attempt_at: '2026-05-18T11:01:00.000Z',
      metadata: expect.objectContaining({ deletionAttempts: 1 }),
    }))
    expect(writeSecurityAuditLog).not.toHaveBeenCalledWith(expect.objectContaining({
      action: 'privacy-deletion-completed',
    }))
  })

  it('keeps the request pending and records a failed attempt when cascade deletion fails', async () => {
    const dueRequestsChain = createDueRequestsChain([
      { ...dueRequest, metadata: { deletionAttempts: 2 } },
    ])
    const failedUpdateChain = createUpdateChain()
    const rpc = vi.fn(async () => ({
      data: null,
      error: { code: '23503', message: 'UNCLASSIFIED_USER_REFERENCE' },
    }))

    mockAdminClients(
      clientWithTable(dueRequestsChain),
      { rpc } as unknown as SupabaseAdminClient,
      clientWithTable(failedUpdateChain),
    )

    const result = await processDuePrivacyDeletions(
      new Date('2026-05-18T10:01:00.000Z'),
    )

    expect(result).toEqual({
      completed: 0,
      errors: [{ requestId: 'request-1', message: '23503: UNCLASSIFIED_USER_REFERENCE' }],
      scanned: 1,
    })
    expect(failedUpdateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          deletionAttempts: 3,
          lastDeletionError: '23503: UNCLASSIFIED_USER_REFERENCE',
          subjectIdHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      }),
    )
    expect(writeSecurityAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'privacy-deletion-completion-failed',
        result: 'error',
      }),
    )
  })
})

function createDueRequestsChain(
  data: PrivacyDeletionRequestFixture[],
): DueRequestsChain {
  const chain = {} as DueRequestsChain
  chain.select = vi.fn(() => chain)
  chain.eq = vi.fn(() => chain)
  chain.lte = vi.fn(() => chain)
  chain.order = vi.fn(() => chain)
  chain.limit = vi.fn(async () => ({ data, error: null }))
  return chain
}

function createUpdateChain(): UpdateChain {
  const chain = {} as UpdateChain
  chain.update = vi.fn(() => chain)
  chain.eq = vi.fn(() => chain)
  chain.select = vi.fn(() => chain)
  chain.maybeSingle = vi.fn(async () => ({ data: { id: dueRequest.id }, error: null }))
  return chain
}

function createUpsertTable(): UpsertTable {
  return {
    upsert: vi.fn(async () => ({ error: null })),
  }
}

function clientWithTable(table: unknown): SupabaseAdminClient {
  return {
    from: vi.fn(() => table),
  } as unknown as SupabaseAdminClient
}

function mockAdminClients(...clients: SupabaseAdminClient[]) {
  const mockedCreateAdminClient = vi.mocked(createAdminClient)
  clients.forEach((client) => {
    mockedCreateAdminClient.mockReturnValueOnce(client)
  })
}
