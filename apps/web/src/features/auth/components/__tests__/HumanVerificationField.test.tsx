import { act, cleanup, render } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/script', () => ({
  default: function Script({ onReady }: { onReady?: () => void }) {
    useEffect(() => onReady?.(), [onReady])
    return null
  },
}))

describe('HumanVerificationField', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(window, 'sofliaHCaptchaReady')
  })

  it.each(['turnstile', 'hcaptcha'] as const)(
    'renders %s again when the form is remounted after the script loads',
    async (provider) => {
      vi.resetModules()
      vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', provider === 'turnstile' ? 'test-key' : '')
      vi.stubEnv('NEXT_PUBLIC_HCAPTCHA_SITE_KEY', provider === 'hcaptcha' ? 'test-key' : '')
      const renderWidget = vi.fn<(container: HTMLElement, options: {
        callback: (token: string) => void
        'expired-callback': () => void
      }) => string>()
      renderWidget.mockReturnValueOnce('widget-1').mockReturnValueOnce('widget-2')
      const remove = vi.fn()
      vi.stubGlobal(provider, {
        render: renderWidget,
        remove,
        ready: (callback: () => void) => callback(),
      })

      const { HumanVerificationField } = await import('../HumanVerificationField')
      const onTokenChange = vi.fn()
      const firstForm = render(<HumanVerificationField onTokenChange={onTokenChange} />)

      if (provider === 'hcaptcha') {
        const captchaWindow = window as Window & { sofliaHCaptchaReady: () => void }
        act(() => captchaWindow.sofliaHCaptchaReady())
      }
      const firstWidget = renderWidget.mock.calls[0][1]
      act(() => firstWidget.callback('first-token'))
      expect(onTokenChange).toHaveBeenLastCalledWith('first-token')
      firstForm.unmount()
      expect(remove).toHaveBeenCalledWith('widget-1')

      render(<HumanVerificationField onTokenChange={onTokenChange} />)
      expect(renderWidget).toHaveBeenCalledTimes(2)
      const secondWidget = renderWidget.mock.calls[1][1]
      act(() => secondWidget.callback('second-token'))
      expect(onTokenChange).toHaveBeenLastCalledWith('second-token')
      act(() => secondWidget['expired-callback']())
      expect(onTokenChange).toHaveBeenLastCalledWith('')
    },
  )
})
