
import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DELETE as deleteBySlug } from '../../[orgSlug]/business/users/[userId]/route'
import { DELETE as deleteInActiveOrganization } from '../users/[userId]/route'

const { requireBusiness, removeOrganizationMembership, deleteOrganizationUser } = vi.hoisted(() => ({
  requireBusiness: vi.fn(),
  removeOrganizationMembership: vi.fn(),
  deleteOrganizationUser: vi.fn(),
}))

vi.mock('@/lib/auth/requireBusiness', () => ({ requireBusiness }))
vi.mock('@/features/business-panel/services/remove-organization-membership.server', () => ({
  removeOrganizationMembership,
}))
vi.mock('@/features/business-panel/services/businessUsers.server.service', () => ({
  BusinessUsersServerService: { deleteOrganizationUser },
}))

const organizationSlug = 'empresa-prueba'
const userId = 'usuario-prueba'
const request = new NextRequest(
  `http://localhost/api/${organizationSlug}/business/users/${userId}`,
  { method: 'DELETE' },
)

const routes = [
  {
    name: 'sin slug',
    execute: () => deleteInActiveOrganization(request, { params: Promise.resolve({ userId }) }),
    authArgs: [],
  },
  {
    name: 'por slug',
    execute: () => deleteBySlug(request, { params: Promise.resolve({ orgSlug: organizationSlug, userId }) }),
    authArgs: [{ organizationSlug }],
  },
]

describe.each(routes)('Expulsión $name', ({ execute, authArgs }) => {
  beforeEach(() => vi.resetAllMocks())

  it('limita la expulsión a la empresa autenticada y no invoca el borrado global', async () => {
    requireBusiness.mockResolvedValue({ userId: 'actor-prueba', organizationId: 'org-prueba', isOrgAdmin: true })
    removeOrganizationMembership.mockResolvedValue(NextResponse.json({ success: true }))

    expect((await execute()).status).toBe(200)
    expect(requireBusiness).toHaveBeenCalledExactlyOnceWith(...authArgs)
    expect(removeOrganizationMembership).toHaveBeenCalledExactlyOnceWith('actor-prueba', 'org-prueba', userId)
    expect(deleteOrganizationUser).not.toHaveBeenCalled()
  })

  it('deniega la expulsión a un miembro ordinario', async () => {
    requireBusiness.mockResolvedValue({ userId: 'actor-prueba', organizationId: 'org-prueba', isOrgAdmin: false })

    expect((await execute()).status).toBe(403)
    expect(removeOrganizationMembership).not.toHaveBeenCalled()
    expect(deleteOrganizationUser).not.toHaveBeenCalled()
  })
})
