'use client'

import { Clock, Mail } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LandingContactForm } from '@/features/landing/components/contact/LandingContactForm'
import { PublicLayout } from '@/features/landing/components/home/PublicLayout'
import surface from '@/features/landing/components/home/PublicSurface.module.css'
import { EcosystemFlow } from '@/features/landing/components/home/EcosystemFlow'

import styles from './ContactPage.module.css'

export function ContactPageClient() {
  const { t } = useTranslation('common')
  return (
    <PublicLayout>
      <section
        className={[surface.wrap, styles.grid].join(' ')}
        aria-labelledby="contact-title"
      >
        <div className={[surface.intro, styles.copy].join(' ')}>
          <p>{t('landing.contactPage.eyebrow')}</p>
          <h1 id="contact-title">
            {t('landing.contactPage.title')}{' '}
            <em>{t('landing.contactPage.titleAccent')}</em>
          </h1>
          <p>{t('landing.contactPage.subtitle')}</p>
          <div className={surface.detail}>
            <a href="mailto:contacto@soflia.ai">
              <Mail size={18} aria-hidden />
              contacto@soflia.ai
            </a>
            <p>
              <Clock size={17} aria-hidden />
              {t('landing.contactPage.responseNote')}
            </p>
            <EcosystemFlow selected={1} undulate />
          </div>
        </div>
        <div className={[styles.panel, surface.detail].join(' ')}>
          <h2>{t('landing.contactPage.formTitle')}</h2>
          <LandingContactForm source="contact_page" tone="home" extended />
        </div>
      </section>
    </PublicLayout>
  )
}
