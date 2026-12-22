'use client'

import { ListboxOption, ListboxOptions } from '@headlessui/react'
import { Check, type LucideIcon } from 'lucide-react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import type { SupportedLanguage } from '@/core/i18n/i18n'
import styles from './LanguagePanel.module.css'

export const LANGUAGE_OPTIONS = [
  { code: 'es', label: 'Español', flag: 'mx' },
  { code: 'en', label: 'English', flag: 'us' },
  { code: 'pt', label: 'Português', flag: 'br' },
] as const satisfies ReadonlyArray<{ code: SupportedLanguage; label: string; flag: string }>

interface LanguagePanelProps {
  language: SupportedLanguage
  onLanguageChange: (language: SupportedLanguage) => void
  headingIcon?: LucideIcon
}

export function LanguagePanel({ language, onLanguageChange, headingIcon }: LanguagePanelProps) {
  const { t } = useTranslation('common')

  return (
    <div className={styles.panel} role="group" aria-label={t('language')}>
      <LanguageHeading label={t('language')} icon={headingIcon} />
      {LANGUAGE_OPTIONS.map((option) => (
        <button
          key={option.code}
          className={styles.option}
          type="button"
          lang={option.code}
          aria-pressed={language === option.code}
          onClick={() => onLanguageChange(option.code)}
        >
          <LanguageOptionContent option={option} />
        </button>
      ))}
    </div>
  )
}

export function LanguageListboxOptions() {
  const { t } = useTranslation('common')

  return (
    <ListboxOptions className={`${styles.panel} ${styles.floating}`} modal={false} transition>
      <LanguageHeading label={t('language')} />
      {LANGUAGE_OPTIONS.map((option) => (
        <ListboxOption key={option.code} value={option.code} className={styles.option} lang={option.code}>
          <LanguageOptionContent option={option} />
        </ListboxOption>
      ))}
    </ListboxOptions>
  )
}

function LanguageHeading({ label, icon: Icon }: { label: string; icon?: LucideIcon }) {
  return (
    <div className={styles.heading} aria-hidden="true">
      {Icon ? <Icon className={styles.headingIcon} size={14} /> : <span className={styles.headingLine} />}
      {label}
    </div>
  )
}

function LanguageOptionContent({ option }: { option: (typeof LANGUAGE_OPTIONS)[number] }) {
  return (
    <>
      <Image className={styles.flag} src={`/language-flags/${option.flag}.svg`} alt="" width={20} height={20} />
      <span>{option.label}</span>
      <Check className={styles.check} size={15} strokeWidth={1.85} aria-hidden="true" />
    </>
  )
}
