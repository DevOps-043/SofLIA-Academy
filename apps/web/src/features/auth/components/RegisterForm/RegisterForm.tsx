'use client';

import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import { ThemeToggle } from '../../../landing/components/home/ThemeToggle';
import { RegisterAccountFields } from './RegisterAccountFields';
import { RegisterDemographicsFields } from './RegisterDemographicsFields';
import { RegisterFooter } from './RegisterFooter';
import { RegisterFormHeader } from './RegisterFormHeader';
import { RegisterNameFields } from './RegisterNameFields';
import { RegisterPasswordFields } from './RegisterPasswordFields';
import { RegisterPhoneField } from './RegisterPhoneField';
import { RegisterStatusMessage } from './RegisterStatusMessage';
import { RegisterSubmitButton } from './RegisterSubmitButton';
import { RegisterTermsField } from './RegisterTermsField';
import { useRegisterFormLogic } from './useRegisterFormLogic';
import { HumanVerificationField } from '../HumanVerificationField';

const LegalDocumentsModal = dynamic(
  () => import('../LegalDocumentsModal').then((mod) => ({ default: mod.LegalDocumentsModal })),
  { ssr: false }
);

export function RegisterForm({ showThemeToggle = true }: { showThemeToggle?: boolean } = {}) {
  const logic = useRegisterFormLogic();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setValue,
  } = logic.form;

  return (
    <>
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="w-full">
        <div
          data-auth-card
          className="bg-white dark:bg-carbon-800 rounded-2xl shadow-xl dark:shadow-2xl border border-gray-200 dark:border-gray-500/30 p-5 sm:p-6 lg:p-8"
        >
          {showThemeToggle && (
            <div className="mb-2 flex justify-end">
              <ThemeToggle />
            </div>
          )}
          {logic.registeredEmail ? (
            <RegisterStatusMessage
              email={logic.registeredEmail}
              t={logic.t}
              onLoginClick={() => logic.setActiveTab('login')}
            />
          ) : (
            <>
              <RegisterFormHeader t={logic.t} />
              <form
                data-auth-form
                noValidate
                onSubmit={handleSubmit(logic.onSubmit, () => logic.setError(null))}
                className="space-y-3"
              >
                <RegisterNameFields t={logic.t} errors={errors} register={register} />
                <RegisterAccountFields t={logic.t} errors={errors} register={register} />
                <RegisterPhoneField
                  t={logic.t}
                  errors={errors}
                  register={register}
                  selectedCountryCode={logic.selectedCountryCode}
                  countryOptions={logic.countryOptions}
                  onCountryChange={logic.handleCountryChange}
                />
                <RegisterDemographicsFields
                  t={logic.t}
                  errors={errors}
                  register={register}
                  setValue={setValue}
                  dateOfBirth={logic.form.watch("dateOfBirth")}
                  selectedGender={logic.selectedGender ?? null}
                  genderOptions={logic.genderOptions}
                  maxDateOfBirth={logic.maxDateOfBirth}
                />
                <RegisterPasswordFields t={logic.t} errors={errors} register={register} />
                <RegisterTermsField
                  t={logic.t}
                  acceptTerms={logic.acceptTerms}
                  error={errors.acceptTerms}
                  register={register}
                  onOpenLegalModal={() => logic.setShowLegalModal(true)}
                />
                <HumanVerificationField key={logic.captchaAttempt} onTokenChange={logic.setCaptchaToken} />
                {logic.error && (
                  <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
                    {logic.error}
                  </p>
                )}
                {Object.keys(errors).length > 0 && (
                  <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                    {logic.t('auth.register.reviewFields')}
                  </p>
                )}
                <RegisterSubmitButton t={logic.t} isPending={isSubmitting} />
              </form>
              <RegisterFooter t={logic.t} onLoginClick={() => logic.setActiveTab('login')} />
            </>
          )}
        </div>
      </motion.div>
      {logic.showLegalModal && (
        <LegalDocumentsModal isOpen={logic.showLegalModal} onClose={() => logic.setShowLegalModal(false)} />
      )}
    </>
  );
}
