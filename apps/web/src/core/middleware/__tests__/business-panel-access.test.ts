import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createAdminClient } from '../../../lib/supabase/admin'
import { validateBusinessAccess } from '../auth.middleware'
import { validateRoleAccess } from '../auth.validation'

vi.mock('../../../lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('../auth.validation', () => ({ validateRoleAccess: vi.fn() }))

const request = new NextRequest('https://soflia.test/acme/business-panel/users')

function mockMembership(role?: string, status = 'active') {
  const query = {
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: role ? { role, status } : null,
      error: null,
    }),
    select: vi.fn().mockReturnThis(),
  }
  const from = vi.fn().mockReturnValue(query)
  vi.mocked(createAdminClient).mockReturnValue(
    { from } as unknown as ReturnType<typeof createAdminClient>,
  )
  return { ...query, from }
}

describe('organization administration access', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(validateRoleAccess).mockResolvedValue({
      isValid: true, userId: 'user-1', role: 'Business',
    })
  })

  it.each(['owner', 'admin'])('allows an active %s of the requested organization', async (role) => {
    const query = mockMembership(role)

    expect(await validateBusinessAccess(request, 'user-1', 'acme')).toBeNull()
    expect(query.from).toHaveBeenCalledWith('organization_users')
    expect(query.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(query.eq).toHaveBeenCalledWith('organizations.slug', 'acme')
    expect(query.eq).toHaveBeenCalledWith('organizations.is_active', true)
  })

  it.each(['member', undefined])('denies ordinary members and accounts outside the organization (%s)', async (role) => {
    mockMembership(role)

    const result = await validateBusinessAccess(request, 'user-1', 'acme')

    expect(result?.headers.get('location')).toBe('https://soflia.test/dashboard?error=insufficient_permissions')
  })

  it('keeps the suspension notice for suspended administrators', async () => {
    mockMembership('admin', 'suspended')

    const result = await validateBusinessAccess(request, 'user-1', 'acme')

    expect(result?.headers.get('location')).toBe('https://soflia.test/acme/suspended')
  })

  it('preserves access for a platform administrator without a membership', async () => {
    vi.mocked(validateRoleAccess).mockResolvedValue({
      isValid: true, userId: 'platform-admin', role: 'Administrador',
    })
    mockMembership()

    expect(await validateBusinessAccess(request, 'platform-admin', 'acme')).toBeNull()
  })

  it('denies access when the membership lookup fails', async () => {
    const query = mockMembership()
    query.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'unavailable' } })

    const result = await validateBusinessAccess(request, 'user-1', 'acme')

    expect(result?.headers.get('location')).toBe('https://soflia.test/dashboard?error=insufficient_permissions')
  })

  it('does not query memberships without a valid session', async () => {
    vi.mocked(validateRoleAccess).mockResolvedValue({ isValid: false, error: 'No session found' })

    const result = await validateBusinessAccess(request, null, 'acme')

    expect(result?.headers.get('location')).toBe('https://soflia.test/auth?error=unauthorized')
    expect(createAdminClient).not.toHaveBeenCalled()
  })
})
