'use client';

import { Listbox, ListboxButton } from '@headlessui/react';
import { ChevronDown } from 'lucide-react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/core/providers/I18nProvider';
import { LANGUAGE_OPTIONS, LanguageListboxOptions } from '@/core/components/LanguageSelector/LanguagePanel';
import { NavigationIcon } from './NavigationIcon';
import styles from './LanguageMenu.module.css';

export function LanguageMenu() {
  const { t } = useTranslation('home');
  const { language, setLanguage } = useLanguage();
  const currentLanguage = LANGUAGE_OPTIONS.find(({ code }) => code === language);

  return (
    <Listbox as="div" className={styles.menu} value={language} onChange={setLanguage}>
      <ListboxButton
        className={styles.trigger}
        aria-label={`${t('nav.language')}, ${currentLanguage?.label ?? language}`}
      >
        <NavigationIcon name="language" />
        <motion.span
          key={language}
          initial={{ opacity: 0.6, y: 2 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {language.toUpperCase()}
        </motion.span>
        <span className={styles.chevron} aria-hidden="true"><ChevronDown size={14} /></span>
      </ListboxButton>

      <LanguageListboxOptions />
    </Listbox>
  );
}
