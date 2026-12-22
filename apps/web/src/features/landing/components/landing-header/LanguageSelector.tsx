import { AnimatePresence, motion } from 'framer-motion';
import { Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SupportedLanguage } from '@/core/i18n/i18n';
import { LanguagePanel } from '@/core/components/LanguageSelector/LanguagePanel';

interface LanguageSelectorProps {
  isOpen: boolean;
  language: SupportedLanguage;
  onOpenChange: (isOpen: boolean) => void;
  onOtherDropdownClose: () => void;
  onLanguageChange: (language: SupportedLanguage) => void;
}

export function LanguageSelector({
  isOpen,
  language,
  onOpenChange,
  onOtherDropdownClose,
  onLanguageChange,
}: LanguageSelectorProps) {
  const { t } = useTranslation('home');

  return (
    <div className="relative language-dropdown">
      <motion.button
        type="button"
        onClick={() => {
          onOpenChange(!isOpen);
          onOtherDropdownClose();
        }}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        className="rounded-xl p-2.5 text-gray-500 transition-all hover:bg-gray-100 hover:text-primary dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
        aria-expanded={isOpen}
        aria-label={t('nav.language')}
      >
        <Globe size={20} />
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="absolute right-0 top-full z-50 mt-2 w-52"
          >
            <LanguagePanel
              language={language}
              onLanguageChange={(value) => {
                onLanguageChange(value);
                onOpenChange(false);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
