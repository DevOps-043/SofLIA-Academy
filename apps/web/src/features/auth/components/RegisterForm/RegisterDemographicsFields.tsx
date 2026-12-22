import { motion } from 'framer-motion'
import { OrganizationRegisterDatePicker } from '../OrganizationAuth/organization-register-form/OrganizationRegisterDatePicker'
import { OrganizationRegisterDropdown } from '../OrganizationAuth/organization-register-form/OrganizationRegisterDropdown'
import type {
  FieldErrors,
  UseFormRegister,
  UseFormSetValue,
} from 'react-hook-form'
import type { SelectOption } from '../../../../core/components/SelectField/SelectField'
import type { RegisterFormData } from '../../types/auth.types'
import type { UserGender } from '../../../../lib/schemas/user-demographics.schema'
const palette = {
  primaryColor: 'var(--aqua)',
  textColor: 'var(--ink)',
  focusColor: 'var(--aqua)',
  inputBgColor: 'rgb(var(--rgb) / .035)',
  borderColor: 'var(--rule)',
  cardBg: 'rgb(var(--glass))',
}

type Translate = (key: string) => string

interface RegisterDemographicsFieldsProps {
  t: Translate
  errors: FieldErrors<RegisterFormData>
  register: UseFormRegister<RegisterFormData>
  setValue: UseFormSetValue<RegisterFormData>
  selectedGender: UserGender | null
  genderOptions: SelectOption[]
  dateOfBirth?: string | null
  maxDateOfBirth: string
}

export function RegisterDemographicsFields({
  t,
  errors,
  register,
  setValue,
  selectedGender,
  genderOptions,
  dateOfBirth,
  maxDateOfBirth,
}: RegisterDemographicsFieldsProps) {
  return (
    <div className="space-y-3">
      <h2
        data-auth-section-title
        className="text-sm font-semibold uppercase tracking-wide text-gray-500 dark:text-white/60"
      >
        {t('demographics.sectionTitle')}
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.48, duration: 0.4 }}
        >
          <OrganizationRegisterDatePicker
            id="dateOfBirth"
            label={t('demographics.dateOfBirth')}
            value={dateOfBirth}
            palette={palette}
            onChange={(date) =>
              setValue('dateOfBirth', date, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
            error={errors.dateOfBirth?.message}
            maxDate={new Date(maxDateOfBirth + 'T00:00:00')}
            registration={register('dateOfBirth')}
          />
        </motion.div>
        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.5, duration: 0.4 }}
        >
          <OrganizationRegisterDropdown
            id="gender"
            value={selectedGender || ''}
            onChange={(value) =>
              setValue('gender', value ? (value as UserGender) : null, {
                shouldValidate: true,
              })
            }
            options={genderOptions}
            placeholder={t('demographics.gender.placeholder')}
            label={t('demographics.gender.label')}
            error={errors.gender?.message}
          />
        </motion.div>
      </div>
    </div>
  )
}
