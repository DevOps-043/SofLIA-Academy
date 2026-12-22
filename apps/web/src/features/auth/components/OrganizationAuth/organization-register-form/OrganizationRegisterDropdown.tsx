'use client'

import * as Select from '@radix-ui/react-select'
import { Check, ChevronDown } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { OrganizationAuthPalette } from '../organization-auth.styles'
import styles from './RegisterControls.module.css'

interface DropdownProps {
  id: string
  label: string
  options: { value: string | number; label: string }[]
  placeholder: string
  value: string | null | undefined
  onChange: (value: string) => void
  palette?: OrganizationAuthPalette
  error?: string
  compactLabel?: string
}

export function OrganizationRegisterDropdown({
  id,
  label,
  options,
  placeholder,
  value,
  onChange,
  palette,
  error,
  compactLabel,
}: DropdownProps) {
  const colors = {
    '--menu-surface': palette?.cardBg,
    '--menu-ink': palette?.textColor,
    '--menu-accent': palette?.linkColor,
  } as CSSProperties
  return (
    <div data-auth-field>
      <label htmlFor={id} className={compactLabel ? 'sr-only' : 'block mb-1.5'}>
        {label}
      </label>
      <Select.Root value={value ?? ''} onValueChange={onChange}>
        <Select.Trigger
          id={id}
          aria-invalid={!!error}
          className={styles.trigger}
          style={{
            backgroundColor: palette?.inputBgColor,
            color: palette?.textColor,
            borderColor: palette?.borderColor,
          }}
        >
          <Select.Value placeholder={placeholder}>{compactLabel}</Select.Value>
          <Select.Icon>
            <ChevronDown size={16} />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            className={styles.menu}
            style={colors}
            position="popper"
            sideOffset={7}
            collisionPadding={14}
          >
            <Select.Viewport>
              {options.map((option) => (
                <Select.Item
                  className={styles.item}
                  key={option.value}
                  value={String(option.value)}
                  textValue={option.label}
                >
                  <Select.ItemText>{option.label}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check size={16} />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
      {error && <p className="auth-error">{error}</p>}
    </div>
  )
}
