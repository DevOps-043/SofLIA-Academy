import * as Select from '@radix-ui/react-select'
import { Check, ChevronDown, MessageSquare, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import s from './LandingContactForm.module.css'

const choices = {
  companySize: [
    ['1-50', 'small'],
    ['51-250', 'medium'],
    ['251-1000', 'large'],
    ['1000+', 'enterprise'],
  ],
  interest: [
    ['demo', 'demo'],
    ['assessment', 'assessment'],
    ['enterprise', 'enterprise'],
    ['support', 'support'],
  ],
} as const

export function ContactSelect({
  name,
  value,
  onChange,
}: {
  name: keyof typeof choices
  value?: string
  onChange: (next: string) => void
}) {
  const { t } = useTranslation('common')
  const key = 'landing.contactPage.form.' + name
  const label = t(key)
  const Icon = name === 'companySize' ? Users : MessageSquare
  return (
    <Select.Root
      name={name}
      value={value ?? ''}
      onValueChange={(v) => onChange(v === 'clear' ? '' : v)}
    >
      <Select.Trigger
        aria-label={label}
        className={[s.control, s.trigger].join(' ')}
      >
        <Icon size={17} aria-hidden />
        <Select.Value placeholder={label} />
        <Select.Icon asChild>
          <ChevronDown size={16} aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={7}
          collisionPadding={12}
          className={s.menu}
        >
          <Select.Viewport>
            <Select.Item value="clear" className={s.option}>
              <Select.ItemText>{label}</Select.ItemText>
            </Select.Item>
            {choices[name].map(([id, token]) => (
              <Select.Item key={id} value={id} className={s.option}>
                <Select.ItemText>{t(key + 'Options.' + token)}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check size={16} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}
