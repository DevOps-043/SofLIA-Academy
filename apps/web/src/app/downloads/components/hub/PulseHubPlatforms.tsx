'use client'

import { PlatformLogo } from './PlatformLogo'
import { HubIcon } from './HubIcon'
import { NavigationIcon } from '@/features/landing/components/home/NavigationIcon'
import { Check, Clock } from 'lucide-react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { SectionHeading } from '@/features/landing/components/home/SectionHeading'
import { SpotlightCard } from '@/features/landing/components/home/react-bits/SpotlightCard'
import homeStyles from '@/features/landing/components/home/SofliaHome.module.css'
import type { ReleaseData } from '../../types'
import type { HubPlatform } from './usePlatformDetection'
import styles from './pulse-hub.module.css'

const PLATFORMS: HubPlatform[] = ['windows', 'mac', 'linux']

interface PulseHubPlatformsProps {
  loading?: boolean
  release: ReleaseData | null
  detectedPlatform: HubPlatform | null
}

export function PulseHubPlatforms({
  loading,
  release,
  detectedPlatform,
}: PulseHubPlatformsProps) {
  const { t } = useTranslation('hub')

  return (
    <section
      id="plataformas"
      className={`${homeStyles.section} ${homeStyles.shell}`}
      aria-labelledby="hub-platforms-title"
    >
      <SectionHeading
        titleId="hub-platforms-title"
        eyebrow={t('platforms.eyebrow')}
        title={t('platforms.title')}
        description={t('platforms.description')}
      />

      <div className={styles.platformsGrid}>
        {PLATFORMS.map((id, index) => {
          const asset = release?.assets[id]
          const isDetected = id === detectedPlatform

          return (
            <motion.div
              key={id}
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{
                delay: index * 0.1,
                duration: 0.45,
                ease: [0.16, 1, 0.3, 1],
              }}
            >
              <SpotlightCard
                className={`${styles.platformCard} ${
                  isDetected ? styles.platformCardDetected : ''
                }`}
              >
                <header className={styles.platformHeader}>
                  <span className={styles.platformIcon} data-os={id}>
                    <PlatformLogo platform={id} />
                  </span>
                  {isDetected ? (
                    <span className={styles.platformDetectedBadge}>
                      <Check size={12} aria-hidden="true" />
                      {t('platforms.recommended')}
                    </span>
                  ) : null}
                </header>

                <h3>{t(`platforms.items.${id}.name`)}</h3>

                <ul className={styles.platformSpecs}>
                  <li>
                    <HubIcon name="system" size={19} />
                    {t(`platforms.items.${id}.compat`)}
                  </li>
                  <li>
                    <HubIcon name="ram" size={19} />
                    {t('platforms.ram')}
                  </li>
                  <li>
                    <HubIcon name="disk" size={19} />
                    {t('platforms.disk')}
                  </li>
                </ul>

                <div className={styles.platformFooter}>
                  {asset ? (
                    <>
                      <span className={styles.platformSize}>
                        {t('platforms.sizeLabel')}: {asset.size}
                      </span>
                      <a
                        aria-label={t('hero.downloadFor', {
                          platform: t(`platforms.items.${id}.name`),
                        })}
                        href={asset.url}
                        className={homeStyles.primaryButton}
                        download
                      >
                        <NavigationIcon name="download" />
                        {t('platforms.download')}
                      </a>
                    </>
                  ) : (
                    <>
                      <span className={styles.platformComingSoon}>
                        <Clock size={15} aria-hidden="true" />
                        {loading
                          ? t('state.loading')
                          : !release
                            ? t('state.error')
                            : t('platforms.comingSoon')}
                      </span>
                      {release && (
                        <p className={styles.platformComingSoonNote}>
                          {t('platforms.comingSoonNote', {
                            platform: t(`platforms.items.${id}.name`),
                          })}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </SpotlightCard>
            </motion.div>
          )
        })}
      </div>
    </section>
  )
}
