'use client'

import {
  type CSSProperties,
  type ReactNode,
  Suspense,
  useRef,
  useSyncExternalStore,
} from 'react'
import { MotionConfig, useReducedMotion } from 'motion/react'
import { useLanguage } from '@/core/providers/I18nProvider'
import { LanguageMenu } from '@/features/landing/components/home/LanguageMenu'
import { ThemeToggle } from '@/features/landing/components/home/ThemeToggle'
import { Sculpture } from '@/features/landing/components/home/Sculpture'
import { Mark } from '@/features/landing/components/home/PublicLayout'
import { copy } from '@/features/landing/components/home/evolutionCopy'
import home from '@/features/landing/components/home/SofliaHome.module.css'
import styles from './AuthPage.module.css'

function AuthFormFallback() {
  return (
    <div className={styles.formFallback} aria-label="Cargando acceso">
      <span />
      <span />
      <span />
    </div>
  )
}

const desktopQuery = '(min-width: 851px)'
function subscribeDesktop(update: () => void) {
  const media = window.matchMedia(desktopQuery)
  media.addEventListener('change', update)
  return () => media.removeEventListener('change', update)
}

interface AuthShellProps {
  children: ReactNode
  organization?: {
    identity: ReactNode
    style: CSSProperties
    registration: boolean
  }
}
export function AuthShell({ children, organization }: AuthShellProps) {
  const { language } = useLanguage()
  const labels = copy[language] ?? copy.es
  const reduced = useReducedMotion()
  const desktop = useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(desktopQuery).matches,
    () => false,
  )
  const panel = useRef<HTMLElement>(null)
  return (
    <MotionConfig reducedMotion="user">
      <main
        data-organization={
          organization
            ? organization.registration
              ? 'registration'
              : 'login'
            : undefined
        }
        data-loading={(organization && !organization.identity) || undefined}
        style={organization?.style}
        className={[home.page, styles.access].join(' ')}
        onPointerMove={(event) => {
          if (reduced || event.pointerType !== 'mouse' || !panel.current) return
          const bounds = panel.current.getBoundingClientRect()
          const x = Math.min(
            bounds.width,
            Math.max(0, event.clientX - bounds.left),
          )
          const y = Math.min(
            bounds.height,
            Math.max(0, event.clientY - bounds.top),
          )
          const side =
            Math.min(x, bounds.width - x) < Math.min(y, bounds.height - y)
          const edgeX = x < bounds.width / 2 ? 0 : bounds.width
          const edgeY = y < bounds.height / 2 ? 0 : bounds.height
          panel.current.style.setProperty('--glint', (side ? edgeX : x) + 'px')
          panel.current.style.setProperty(
            '--glint-y',
            (side ? y : edgeY) + 'px',
          )
        }}
      >
        <header className={styles.top}>
          <a href="/" className={styles.brand}>
            <Mark size={38} />
            SofLIA
          </a>
          <div className={styles.tools}>
            <LanguageMenu />
            <ThemeToggle />
          </div>
        </header>
        <div className={styles.stage}>
          {organization ? (
            (organization.identity ?? <div aria-hidden />)
          ) : (
            <div className={styles.visual} aria-hidden>
              <div className={styles.knot}>{desktop && <Sculpture />}</div>
              <div className={styles.signature}>
                Move to <em>Evolve</em>
              </div>
            </div>
          )}
          <section className={styles.formColumn} ref={panel}>
            <Suspense fallback={<AuthFormFallback />}>{children}</Suspense>
          </section>
        </div>
        <footer className={styles.bottom}>
          <a href="/privacy">{labels.privacy}</a>
          <a href="/terms">{labels.terms}</a>
          <a href="/contact">{labels.talk}</a>
        </footer>
      </main>
    </MotionConfig>
  )
}
