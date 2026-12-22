'use client'
import { productImage } from './Sculpture'
import type { Product } from './productGlass'
import Image from 'next/image'
import {
  Fragment,
  type CSSProperties,
  type ReactNode,
  useState,
  useEffect,
  useRef,
} from 'react'
import { motion, MotionConfig, useReducedMotion, useScroll } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLanguage } from '@/core/providers/I18nProvider'
import { NavigationIcon } from './NavigationIcon'
import { LanguageMenu } from './LanguageMenu'
import { ThemeToggle } from './ThemeToggle'
import { copy } from './evolutionCopy'
import s from './Evolution.module.css'

import homeStyles from './SofliaHome.module.css'
import surface from './PublicSurface.module.css'
const sections = ['sistema', 'metodologia', 'preguntas']

// The app shell scrolls the body independently from the window.
export function usePageScroll(options: Parameters<typeof useScroll>[0] = {}) {
  const container = useRef<HTMLElement | null>(
    typeof document === 'undefined' ? null : document.body,
  )
  return useScroll({ ...options, container })
}

export function Mark({
  size = 40,
  product,
}: {
  size?: number
  product?: Product
}) {
  return (
    <Image
      className={s.mark}
      data-product={product}
      src={product ? productImage(product, true) : '/Logo.png'}
      width={size}
      height={size}
      alt=""
    />
  )
}

// Keep actual spaces between words for wrapping, selection and screen readers.
export function TitleWords({ text }: { text: string }) {
  const words = text.split(' ')
  return words.map((word, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span
        className={s.word}
        style={{ '--order': Math.min(i, 6) } as CSSProperties}
      >
        {word}
      </span>
    </Fragment>
  ))
}

export function Heading({ text }: { text: string }) {
  return (
    <h2 className={s.heading}>
      <TitleWords text={text} />
    </h2>
  )
}

function useLabels() {
  const { language } = useLanguage()
  return copy[language] ?? copy.es
}

export function ContactLink() {
  const c = useLabels()
  return (
    <a className={s.cta} href="/contact">
      {c.talk}
      <ArrowUpRight size={19} />
    </a>
  )
}

export function PublicLayout({
  home = false,
  children,
}: {
  home?: boolean
  children: ReactNode
}) {
  const c = useLabels()
  const { t } = useTranslation('home')
  const reduced = useReducedMotion()
  const { scrollYProgress } = usePageScroll()
  const prefix = home ? '' : '/'
  const [hover, setHover] = useState(-1)
  const [menu, setMenu] = useState(false)
  const [current, setCurrent] = useState(-1)
  useEffect(() => {
    if (!home) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting)
            setCurrent(sections.indexOf(entry.target.id))
      },
      { rootMargin: '-20% 0px -65% 0px' },
    )
    for (const el of document.querySelectorAll(
      '#inicio > section,#inicio > footer,#inicio > [data-intro]',
    ))
      observer.observe(el)
    return () => observer.disconnect()
  }, [home])

  const header = (
    <header
      className={s.header}
      onPointerMove={(event) => {
        if (reduced || event.pointerType !== 'mouse') return
        const bar = event.currentTarget
        bar.style.setProperty(
          '--reflection',
          event.clientX - bar.getBoundingClientRect().left + 'px',
        )
      }}
    >
      <a
        className={s.brand}
        href={prefix + '#inicio'}
        onClick={() => setMenu(false)}
      >
        <Image src="/Logo.png" width={40} height={40} alt="" priority />
        SofLIA
      </a>
      <nav
        onMouseLeave={() => setHover(-1)}
        id="main-nav"
        aria-label={t('nav.primaryLabel')}
        data-open={menu}
      >
        {sections.map((id, i) => (
          <a
            key={id}
            aria-current={current === i ? 'location' : undefined}
            onMouseEnter={() => setHover(i)}
            href={prefix + '#' + id}
            onClick={() => setMenu(false)}
          >
            {(hover === -1 ? current : hover) === i && (
              <motion.span
                aria-hidden
                className={s.lens}
                layoutId="lens"
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 32,
                }}
              />
            )}
            {c.nav[i]}
          </a>
        ))}
        <a className={s.mobile} href="/auth">
          {c.access}
          <NavigationIcon name="login" />
        </a>
        <div className={s.mobile}>
          <ThemeToggle />
        </div>
      </nav>
      <div className={s.actions}>
        <LanguageMenu />
        <div className={s.desktop}>
          <ThemeToggle />
        </div>
        <a
          className={s.download}
          href="/downloads"
          aria-label={t('nav.downloadHub')}
        >
          <NavigationIcon name="download" />
          <span>{t('nav.downloadHub')}</span>
          <b>SofLIA Hub</b>
        </a>
        <a className={s.login} href="/auth">
          {c.access}
          <NavigationIcon name="login" />
        </a>
        <button
          className={s.mobile}
          aria-expanded={menu}
          aria-controls="main-nav"
          aria-label={t(menu ? 'nav.closeMenu' : 'nav.openMenu')}
          onClick={() => setMenu(!menu)}
        >
          <NavigationIcon name="menu" />
        </button>
      </div>
      <motion.div
        aria-hidden
        className={s.reading}
        style={{ scaleX: scrollYProgress }}
      />
    </header>
  )
  const footer = (
    <footer className={s.footer}>
      <Heading text={c.close} />
      <ContactLink />
      <div>
        <a
          className={s.brand}
          href={prefix + '#inicio'}
          aria-label="SofLIA · Move to Evolve"
        >
          <Mark size={34} />
          SofLIA <em>Move to Evolve</em>
        </a>
        <a href="/downloads">{t('nav.downloadHub')}</a>
        <a href="/privacy">{c.privacy}</a>
        <a href="/terms">{c.terms}</a>
      </div>
    </footer>
  )
  return (
    <MotionConfig reducedMotion="user">
      <main
        className={home ? s.page : [homeStyles.page, surface.surface].join(' ')}
        id={home ? 'inicio' : undefined}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setMenu(false)
        }}
      >
        {home ? (
          header
        ) : (
          <div className={s.page} style={{ display: 'contents' }}>
            {header}
          </div>
        )}
        {children}
        {home ? (
          footer
        ) : (
          <div className={s.page} style={{ display: 'contents' }}>
            {footer}
          </div>
        )}
      </main>
    </MotionConfig>
  )
}
