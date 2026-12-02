import { useEffect, useRef } from 'react';
import type { TFunction } from 'i18next';

interface RegisterStatusMessageProps {
  email: string;
  t: TFunction<'common'>;
  onLoginClick: () => void;
}

export function RegisterStatusMessage({ email, t, onLoginClick }: RegisterStatusMessageProps) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="space-y-4 text-center">
      <div data-auth-header role="status">
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold text-primary dark:text-white">
          {t('auth.register.confirmationTitle')}
        </h1>
        <p className="break-words text-sm text-gray-600 dark:text-white/70">
          {t('auth.register.confirmationBody', { email })}
        </p>
      </div>
      <button
        data-auth-primary
        type="button"
        onClick={onLoginClick}
        className="w-full rounded-xl bg-primary px-6 py-3 font-semibold text-white"
      >
        {t('auth.register.goToLogin')}
      </button>
    </div>
  );
}
