import { motion } from 'framer-motion';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import type { TFunction } from 'i18next';
import { PASSWORD_REQUIREMENTS } from '@/lib/validation/password-security/types';
import type { RegisterFormData } from '../../types/auth.types';
import { PasswordInput } from '../PasswordInput';

interface RegisterPasswordFieldsProps {
  t: TFunction<'common'>;
  errors: FieldErrors<RegisterFormData>;
  register: UseFormRegister<RegisterFormData>;
}

export function RegisterPasswordFields({ t, errors, register }: RegisterPasswordFieldsProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5, duration: 0.4 }}>
        <label htmlFor="password" className="block text-sm font-medium mb-2 text-primary dark:text-white/90">
          {t('auth.register.passwordLabel')}
        </label>
        <PasswordInput
          id="password"
          placeholder="••••••••"
          autoComplete="new-password"
          aria-describedby="register-password-requirements"
          aria-invalid={!!errors.password}
          error={errors.password?.message}
          {...register('password')}
        />
      </motion.div>
      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.55, duration: 0.4 }}>
        <label htmlFor="confirmPassword" className="block text-sm font-medium mb-2 text-primary dark:text-white/90">
          {t('auth.register.confirmPasswordLabel')}
        </label>
        <PasswordInput
          id="confirmPassword"
          placeholder="••••••••"
          autoComplete="new-password"
          aria-invalid={!!errors.confirmPassword}
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
      </motion.div>
      <p id="register-password-requirements" className="text-xs text-gray-600 dark:text-white/70 sm:col-span-2">
        {t('auth.register.passwordRequirements', {
          min: PASSWORD_REQUIREMENTS.minLength,
          max: PASSWORD_REQUIREMENTS.maxLength,
        })}
      </p>
    </div>
  );
}
