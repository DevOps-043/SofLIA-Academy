'use client'

import { Download, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { HubIcon } from './HubIcon'
import { NavigationIcon } from '@/features/landing/components/home/NavigationIcon'
import surface from '@/features/landing/components/home/PublicSurface.module.css'
import { Sculpture } from '@/features/landing/components/home/Sculpture'
import homeStyles from '@/features/landing/components/home/SofliaHome.module.css'
import type { ReleaseData } from '../../types'
import type { HubPlatform } from './usePlatformDetection'
import styles from './pulse-hub.module.css'

interface PulseHubHeroProps {
  release: ReleaseData | null
  loading: boolean
  error: string | null
  detectedPlatform: HubPlatform | null
  onRetry: () => void
  onOpenChangelog: () => void
}

export function PulseHubHero({
  release,
  loading,
  error,
  detectedPlatform,
  onRetry,
  onOpenChangelog,
}: PulseHubHeroProps) {
  const { t } = useTranslation('hub')

  const detectedAsset = detectedPlatform
    ? release?.assets[detectedPlatform]
    : undefined

  return (
    <section
      className={`${styles.hero} ${surface.wrap}`}
      aria-labelledby="hub-hero-title"
    >
      <div className={surface.intro}>
        <p>{t('hero.eyebrow')}</p>
        <h1 id="hub-hero-title">
          {t('hero.titleStart')} <em>{t('hero.titleHighlight')}</em>
        </h1>

        <p className={styles.heroDescription}>{t('hero.description')}</p>

        {loading ? (
          <span className={styles.heroState} role="status">
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            {t('state.loading')}
          </span>
        ) : null}

        {!loading && error ? (
          <span
            className={`${styles.heroState} ${styles.heroStateError}`}
            role="alert"
          >
            {t('state.error')}
            <button
              type="button"
              className={styles.heroRetry}
              onClick={onRetry}
            >
              <RefreshCw size={13} aria-hidden="true" className="mr-1 inline" />
              {t('state.retry')}
            </button>
          </span>
        ) : null}

        {release ? (
          <div className={styles.heroBadge}>
            {t('hero.versionBadge', { version: release.version })}
            <span className={styles.heroBadgeDate}>· {release.date}</span>
          </div>
        ) : null}

        <div className={styles.heroActions}>
          {detectedAsset && detectedPlatform ? (
            <a
              href={detectedAsset.url}
              className={homeStyles.primaryButton}
              download
            >
              <NavigationIcon name="download" />
              {t('hero.downloadFor', {
                platform: t(`platforms.items.${detectedPlatform}.name`),
              })}
            </a>
          ) : (
            <a href="#plataformas" className={homeStyles.primaryButton}>
              <NavigationIcon name="download" />
              {t('hero.goToPlatforms')}
            </a>
          )}
          <button
            type="button"
            className={homeStyles.secondaryButton}
            onClick={onOpenChangelog}
          >
            <HubIcon name="history" size={21} />
            {t('hero.changelogCta')}
          </button>
        </div>
      </div>
      <div className={styles.art} aria-hidden>
        <div className={styles.stack}>
          <i />
          <i />
          <div>
            <Sculpture inline product="Hub" />
          </div>
          <span>
            <Download size="47%" strokeWidth={1.65} />
          </span>
        </div>
      </div>
      <ul className={styles.safetyStrip}>
        <li>
          <ShieldCheck size={15} aria-hidden="true" />
          {t('safety.official')}
        </li>
        <li>
          <ShieldCheck size={15} aria-hidden="true" />
          {t('safety.source')}
        </li>
        <li>
          <ShieldCheck size={15} aria-hidden="true" />
          {t('safety.updates')}
        </li>
      </ul>
    </section>
  )
}
