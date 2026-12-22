import { AnimatePresence, motion } from 'framer-motion'
import { ChevronRight, Globe2 } from 'lucide-react'

import { LanguagePanel } from '../LanguageSelector/LanguagePanel'
import { cn } from '@/shared/utils/cn'
import { MenuItem } from './MenuItem'
import styles from './UserDropdown.module.css'

interface LanguageSubmenuProps {
  activeSubmenu: string | null
  isMounted: boolean
  language: 'es' | 'en' | 'pt'
  setActiveSubmenu: (submenu: string | null) => void
  setLanguage: (language: 'es' | 'en' | 'pt') => void
  t: (key: string) => string
}

export function LanguageSubmenu({
  activeSubmenu,
  isMounted,
  language,
  setActiveSubmenu,
  setLanguage,
  t,
}: LanguageSubmenuProps) {
  const isOpen = activeSubmenu === 'language'

  return (
    <div>
      <MenuItem
        icon={Globe2}
        expanded={isOpen}
        label={isMounted ? t('menu.languages.title') : '...'}
        rightElement={(
          <div className={styles.languageMeta}>
            <span>{language.toUpperCase()}</span>
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5',
                styles.languageChevron,
                isOpen && styles.languageChevronOpen,
              )}
            />
          </div>
        )}
        onClick={() => setActiveSubmenu(isOpen ? null : 'language')}
      />
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className={styles.languagePanel}>
              <LanguagePanel
                language={language}
                onLanguageChange={(value) => {
                  setLanguage(value)
                  setActiveSubmenu(null)
                }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
