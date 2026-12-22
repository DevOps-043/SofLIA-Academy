import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  signedIn: true,
  push: vi.fn(),
  refreshUser: vi.fn(async () => null),
}))

vi.mock('next/navigation', () => ({
  useParams: () => ({ token: 'valid-bulk-invite-token-1234567890' }),
  useRouter: () => ({ push: mocks.push }),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock('@/core/providers/I18nProvider', () => ({
  useLanguage: () => ({ language: 'en' }),
}))

vi.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({
    loading: false,
    refreshUser: mocks.refreshUser,
    user: mocks.signedIn
      ? {
          display_name: 'Current user',
          email: 'user@example.com',
          id: 'user-1',
        }
      : null,
  }),
}))

vi.mock('@/app/auth/AuthShell', () => ({
  AuthShell: ({
    children,
    organization,
  }: {
    children: ReactNode
    organization?: { identity: ReactNode }
  }) => (
    <div>
      {organization?.identity}
      {children}
    </div>
  ),
}))

vi.mock(
  '@/features/auth/components/SocialLoginButtons/SocialLoginButtons',
  () => ({ SocialLoginButtons: () => null }),
)

import InvitePage from '../page'

describe('InvitePage', () => {
  const validInvite = () =>
    jsonResponse({
      invite: {
        expiresAt: '2099-01-01T00:00:00.000Z',
        id: 'link-1',
        name: 'Sales team',
        remainingUses: 5,
        role: 'member',
      },
      organization: {
        accentColor: null,
        googleLoginEnabled: false,
        id: 'org-1',
        logoUrl: '/brand.png',
        microsoftLoginEnabled: false,
        name: 'Ditia',
        primaryColor: null,
        slug: 'ditia',
      },
      success: true,
      valid: true,
    })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })
  beforeEach(() => {
    mocks.signedIn = true
    vi.clearAllMocks()
  })

  it('preserves the invite when opening login and registration', async () => {
    mocks.signedIn = false
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(validInvite())
    render(<InvitePage />)
    expect(await screen.findByRole('img', { name: 'Ditia' })).toHaveAttribute(
      'src',
      '/brand.png',
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: 'auth.invitation.createAccountAndJoin',
      }),
    )
    expect(mocks.push).toHaveBeenCalledWith(
      '/auth/ditia/register?bulk_token=valid-bulk-invite-token-1234567890',
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: 'auth.invitation.alreadyHaveAccount',
      }),
    )
    expect(mocks.push).toHaveBeenCalledWith(
      '/auth/ditia?bulk_token=valid-bulk-invite-token-1234567890',
    )
  })
  it.each([true, false])(
    'opens the organization dashboard after acceptance, alreadyMember=%s',
    async (alreadyMember) => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(validInvite())
        .mockResolvedValueOnce(
          jsonResponse({
            success: true,
            alreadyMember,
            organizationSlug: 'ditia',
          }),
        )
      render(<InvitePage />)
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'auth.invitation.acceptAndJoin',
        }),
      )
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'auth.invitation.goToDashboard',
        }),
      )
      expect(mocks.push).toHaveBeenCalledWith('/ditia/business-user/dashboard')
    },
  )
  it('shows the login link when an invitation is unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({ valid: false, reason: 'expired' }, 400),
    )
    render(<InvitePage />)
    expect(await screen.findByRole('link')).toHaveAttribute('href', '/auth')
    expect(
      screen.queryByText('auth.invitation.acceptAndJoin'),
    ).not.toBeInTheDocument()
  })
  it('keeps a valid invite available when accepting discovers a stale session', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(validInvite())
      .mockResolvedValueOnce(
        jsonResponse(
          { error: 'No autenticado. Por favor inicia sesión.', success: false },
          401,
        ),
      )

    render(<InvitePage />)

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'auth.invitation.acceptAndJoin',
      }),
    )

    await waitFor(() => expect(mocks.refreshUser).toHaveBeenCalledOnce())
    expect(screen.getByRole('alert')).toHaveTextContent(
      'auth.invitation.errors.unauthenticated',
    )
    expect(
      screen.queryByText('auth.invitation.unavailableTitle'),
    ).not.toBeInTheDocument()
  })
})

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    headers: { 'Content-Type': 'application/json' },
    status,
  })
}
