import { describe, expect, it, vi } from 'vitest'
import { redirect } from 'next/navigation'
import LegacySubscriptionPage from '../page'

vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => { throw new Error('NEXT_REDIRECT') }),
}))

describe('Antiguo acceso a planes', () => {
  it.each(['equipo-norte', 'equipo-sur'])('redirige a la configuración de %s', async (orgSlug) => {
    await expect(LegacySubscriptionPage({ params: Promise.resolve({ orgSlug }) }))
      .rejects.toThrow('NEXT_REDIRECT')
    expect(redirect).toHaveBeenLastCalledWith(`/${orgSlug}/business-panel/settings`)
  })
})
