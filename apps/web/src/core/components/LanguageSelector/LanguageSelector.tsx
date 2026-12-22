'use client'

import { Listbox, ListboxButton } from '@headlessui/react'
import { motion } from 'framer-motion'
import { Languages, ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLanguage } from '../../providers/I18nProvider'
import { LanguageListboxOptions } from './LanguagePanel'

interface LanguageSelectorProps {
  className?: string
}

export function LanguageSelector({ className = '' }: LanguageSelectorProps) {
  const { language, setLanguage } = useLanguage()
  const { t } = useTranslation('common')

  return (
    <Listbox as="div" className={`relative z-[1000] ${className}`} value={language} onChange={setLanguage}>
      <ListboxButton
        as={motion.button}
        className="group flex items-center gap-2 px-3 py-2 text-text-secondary dark:text-text-secondary hover:text-primary dark:hover:text-primary transition-colors rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800"
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
        aria-label={t('languageSelector.label', { language: t(`languages.${language}`) })}
      >
        <Languages className="w-5 h-5" />
        <span className="hidden sm:inline text-sm font-medium uppercase">
          {language}
        </span>
        <ChevronDown className="h-4 w-4 transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none" />
      </ListboxButton>
      <LanguageListboxOptions />
    </Listbox>
  )
}
