import { Globe, Moon, Sun } from 'lucide-react';
import { LanguagePanel } from '@/core/components/LanguageSelector/LanguagePanel';
import type { LandingHeaderState } from './types';

interface MobilePreferencesProps {
  state: LandingHeaderState;
}

export function MobilePreferences({ state }: MobilePreferencesProps) {
  return (
    <div className="grid gap-3 px-4 py-2">
      <LanguagePanel language={state.language} onLanguageChange={state.setLanguage} headingIcon={Globe} />

      <div className="flex items-center gap-2">
        <MobileThemeButton active={state.theme === 'light'} onClick={() => state.setTheme('light')}>
          <Sun size={18} />
        </MobileThemeButton>
        <MobileThemeButton active={state.theme === 'dark'} onClick={() => state.setTheme('dark')}>
          <Moon size={18} />
        </MobileThemeButton>
      </div>
    </div>
  );
}

function MobileThemeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg p-2 transition-all hover:scale-[1.05] active:scale-[0.95] ${
        active
          ? 'bg-accent/20 text-accent'
          : 'text-gray-500 hover:bg-gray-100 dark:text-white/70 dark:hover:bg-white/10'
      }`}
    >
      {children}
    </button>
  );
}
