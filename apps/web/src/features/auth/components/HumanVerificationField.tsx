'use client'

import { useEffect, useRef, useState } from 'react'
import Script from 'next/script'

interface HumanVerificationFieldProps {
  onTokenChange: (token: string) => void
}

interface CaptchaApi {
  render: (container: HTMLElement, options: {
    sitekey: string
    callback: (token: string) => void
    'expired-callback': () => void
    'error-callback': () => void
  }) => string
  remove: (widgetId: string) => void
}

type CaptchaWindow = Window & {
  turnstile?: CaptchaApi & { ready: (callback: () => void) => void }
  hcaptcha?: CaptchaApi
  sofliaHCaptchaReady?: () => void
}

const provider = getCaptchaProvider()
const hcaptchaReadyEvent = 'soflia:hcaptcha-ready'
let hcaptchaIsReady = false

export function HumanVerificationField({ onTokenChange }: HumanVerificationFieldProps) {
  const container = useRef<HTMLDivElement>(null)
  const [loadHCaptcha, setLoadHCaptcha] = useState(false)
  const [api, setApi] = useState<CaptchaApi>()
  const [token, setToken] = useState('')

  useEffect(() => {
    if (provider?.name !== 'hcaptcha') return

    const captchaWindow = window as CaptchaWindow
    const onReady = () => setApi(captchaWindow.hcaptcha)
    captchaWindow.sofliaHCaptchaReady = () => {
      hcaptchaIsReady = true
      window.dispatchEvent(new Event(hcaptchaReadyEvent))
    }
    if (hcaptchaIsReady) onReady()
    window.addEventListener(hcaptchaReadyEvent, onReady)
    setLoadHCaptcha(true)
    return () => window.removeEventListener(hcaptchaReadyEvent, onReady)
  }, [])

  useEffect(() => {
    if (!api || !provider || !container.current) return

    let active = true
    const updateToken = (nextToken: string) => {
      if (!active) return
      setToken(nextToken)
      onTokenChange(nextToken)
    }
    const clearToken = () => updateToken('')
    const widgetId = api.render(container.current, {
      sitekey: provider.siteKey,
      callback: updateToken,
      'expired-callback': clearToken,
      'error-callback': clearToken,
    })

    return () => {
      active = false
      api.remove(widgetId)
    }
  }, [api, onTokenChange])

  if (!provider) return null

  return (
    <div className="flex justify-center">
      {provider.name === 'turnstile' ? (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          onReady={() => {
            const turnstile = (window as CaptchaWindow).turnstile
            turnstile?.ready(() => setApi(turnstile))
          }}
        />
      ) : loadHCaptcha && (
        <Script src="https://js.hcaptcha.com/1/api.js?render=explicit&onload=sofliaHCaptchaReady" />
      )}
      <div ref={container} />
      <input type="hidden" name="captchaToken" value={token} readOnly />
    </div>
  )
}

function getCaptchaProvider() {
  if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
    return {
      name: 'turnstile',
      siteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    }
  }

  if (process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY) {
    return {
      name: 'hcaptcha',
      siteKey: process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY,
    }
  }

  return null
}
