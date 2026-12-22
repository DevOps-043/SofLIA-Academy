'use client'

import { HubIcon } from './HubIcon'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { SectionHeading } from '@/features/landing/components/home/SectionHeading'
import { SpotlightCard } from '@/features/landing/components/home/react-bits/SpotlightCard'
import homeStyles from '@/features/landing/components/home/SofliaHome.module.css'
import styles from './pulse-hub.module.css'

interface HubFeature {
  title: string
  description: string
}

const FEATURE_ICONS = [
  'assistant',
  'ecosystem',
  'connections',
  'desktop',
  'activity',
  'controls',
] as const

export function PulseHubFeatures() {
  const { t } = useTranslation('hub')
  const features = t('features.items', { returnObjects: true }) as HubFeature[]

  return (
    <section
      className={`${homeStyles.section} ${homeStyles.shell}`}
      aria-labelledby="hub-features-title"
    >
      <SectionHeading
        titleId="hub-features-title"
        eyebrow={t('features.eyebrow')}
        title={t('features.title')}
        description={t('features.description')}
      />

      <div className={styles.featuresGrid}>
        {features.map((feature, index) => {
          const icon = FEATURE_ICONS[index] ?? 'assistant'
          return (
            <motion.div
              key={feature.title}
              initial={{ opacity: 0, y: 26 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{
                delay: (index % 3) * 0.09,
                duration: 0.45,
                ease: [0.16, 1, 0.3, 1],
              }}
            >
              <SpotlightCard className={styles.featureCard}>
                <span className={styles.featureIcon}>
                  <HubIcon name={icon} />
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </SpotlightCard>
            </motion.div>
          )
        })}
      </div>
    </section>
  )
}
