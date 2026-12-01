import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import type { RegisterFormData } from '../../types/auth.types';
import { registerAction } from '../../actions/register';
import { useAuthTab } from '../AuthTabs/AuthTabContext';
import { getRegisterSchema } from './RegisterForm.schema';
import {
  buildCountryOptions,
  buildGenderOptions,
  resolveCountryDialing,
} from './register-form-options';
import { toRegisterActionFormData } from './register-form-submit';

const REGISTER_DEFAULT_VALUES: RegisterFormData = {
  firstName: '',
  lastName: '',
  username: '',
  countryCode: 'MX',
  phoneNumber: '',
  dateOfBirth: '',
  gender: null,
  email: '',
  confirmEmail: '',
  password: '',
  confirmPassword: '',
  acceptTerms: false,
};

export function useRegisterFormLogic() {
  const { t } = useTranslation('common');
  const { setActiveTab } = useAuthTab();
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [selectedCountryCode, setSelectedCountryCode] = useState('MX');
  const [error, setError] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaAttempt, setCaptchaAttempt] = useState(0);
  const registerSchema = useMemo(() => getRegisterSchema(t), [t]);
  const form = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: REGISTER_DEFAULT_VALUES,
  });

  const handleCountryChange = (countryCode: string | number) => {
    const country = resolveCountryDialing(countryCode);
    if (!country) return;
    setSelectedCountryCode(country.code);
    form.setValue('countryCode', country.code, { shouldValidate: form.formState.isSubmitted });
  };

  const onSubmit = async (data: RegisterFormData) => {
    setError(null);
    try {
      const result = await registerAction(toRegisterActionFormData(data, captchaToken));
      if (result?.success) {
        form.reset();
        setRegisteredEmail(data.email);
        return;
      }
      setError(result?.error || t('auth.register.error'));
    } catch {
      setError(t('auth.register.error'));
    }
    setCaptchaToken('');
    setCaptchaAttempt((attempt) => attempt + 1);
  };

  return {
    t,
    form,
    showLegalModal,
    setShowLegalModal,
    selectedCountryCode,
    error,
    setError,
    registeredEmail,
    captchaAttempt,
    setCaptchaToken,
    setActiveTab,
    countryOptions: buildCountryOptions(),
    genderOptions: buildGenderOptions(t),
    acceptTerms: form.watch('acceptTerms'),
    selectedGender: form.watch('gender'),
    maxDateOfBirth: new Date().toISOString().slice(0, 10),
    handleCountryChange,
    onSubmit,
  };
}
