'use client'

import React from 'react'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  generateCSSVariables,
  getBackgroundStyle,
  hexToRgb,
} from '../../../business-panel/utils/styles'
import { chooseReadableTextColor } from '@/core/theme/color-engine'
import { AuthShell } from '@/app/auth/AuthShell'
import { EcosystemFlow } from '@/features/landing/components/home/EcosystemFlow'
import styles from './OrganizationAccess.module.css'
import {
  OrganizationAuthStylesProvider,
  useOrganizationAuthStyles,
} from './useOrganizationAuthStyles'
import type { OrganizationAuthStyles } from './organization-auth.styles'

function toOpaqueColor(color: string): string {
  if (color.startsWith('#')) return `rgb(${hexToRgb(color)})`

  const rgbaMatch = color.match(/rgba?\(([^)]+)\)/)
  if (rgbaMatch) {
    const [red, green, blue] = rgbaMatch[1].split(',')
    if (red && green && blue) {
      return `rgb(${red.trim()}, ${green.trim()}, ${blue.trim()})`
    }
  }

  return color
}

interface OrganizationAuthLayoutProps {
  organization: {
    id: string
    name: string
    slug?: string | null
    logo_url: string | null
    description?: string | null
    brand_color_primary?: string | null
    brand_color_secondary?: string | null
    brand_font_family?: string | null
    brand_favicon_url?: string | null
    login_styles?: OrganizationAuthStyles | null
  }
  children: React.ReactNode
  isLoading?: boolean
  error?: string | null
  variant?: 'default' | 'registration'
}

export function OrganizationAuthLayout({
  organization,
  children,
  isLoading = false,
  error = null,
  variant = 'default',
}: OrganizationAuthLayoutProps) {
  const { t } = useTranslation('common')
  const organizationSlug = organization.slug || ''
  const initialStyles = React.useMemo(() => {
    const saved = organization.login_styles
    const primary =
      saved?.primary_button_color || organization.brand_color_primary
    const secondary =
      saved?.secondary_button_color || organization.brand_color_secondary
    if (!primary && !secondary) return saved ?? null
    return {
      ...saved,
      ...(primary && { primary_button_color: primary }),
      ...(secondary && { secondary_button_color: secondary }),
    }
  }, [
    organization.login_styles,
    organization.brand_color_primary,
    organization.brand_color_secondary,
  ])
  const authStyles = useOrganizationAuthStyles(organizationSlug, initialStyles)
  const { isDark, loginStyles } = authStyles

  const logoUrl =
    organization.logo_url || organization.brand_favicon_url || '/icono.png'
  const primaryColor = authStyles.palette.primaryColor
  const defaultCardBg = 'var(--home-surface)'
  const defaultText = isDark
    ? 'var(--color-bg-light)'
    : 'var(--color-legacy-0f172a)'
  const defaultBorder = isDark
    ? 'rgba(71, 85, 105, 0.42)'
    : 'rgba(226, 232, 240, 0.88)'
  const defaultPageBg = isDark ? 'var(--color-legacy-0a0f14)' : 'var(--home-bg)'

  const cardBackground = loginStyles?.card_background || defaultCardBg
  const cardOpacity =
    loginStyles?.card_opacity ?? (loginStyles?.card_background ? 0.96 : 0.58)
  const borderColor = loginStyles?.border_color || defaultBorder
  const textColor = loginStyles?.text_color || defaultText

  let cardBackgroundColor = `color-mix(in srgb, ${cardBackground} ${cardOpacity * 100}%, transparent)`
  if (cardBackground.startsWith('#')) {
    cardBackgroundColor = `rgba(${hexToRgb(cardBackground)}, ${cardOpacity})`
  } else {
    const rgbaMatch = cardBackground.match(/rgba?\(([^)]+)\)/)
    if (rgbaMatch) {
      const [red, green, blue] = rgbaMatch[1].split(',')
      if (red && green && blue) {
        cardBackgroundColor = `rgba(${red}, ${green}, ${blue}, ${cardOpacity})`
      }
    }
  }

  const customBackground = getBackgroundStyle(loginStyles)
  const pageStyle: React.CSSProperties = {
    ...(loginStyles?.background_type === 'image' && loginStyles.background_value
      ? {}
      : { backgroundColor: defaultPageBg }),
    ...customBackground,
    ...generateCSSVariables(loginStyles),
    '--autofill-bg': toOpaqueColor(cardBackground),
    '--autofill-text': textColor,
    '--org-primary': primaryColor,
    '--org-action-text': chooseReadableTextColor(primaryColor),
    '--org-link': authStyles.palette.linkColor,
    '--org-secondary':
      loginStyles?.secondary_button_color ||
      loginStyles?.accent_color ||
      primaryColor,
    '--org-highlight':
      loginStyles?.accent_color ||
      loginStyles?.secondary_button_color ||
      primaryColor,
    '--org-panel': cardBackgroundColor,
    '--org-text': textColor,
    '--org-border': borderColor,
    '--org-font': organization.brand_font_family || undefined,
  } as React.CSSProperties

  return (
    <OrganizationAuthStylesProvider value={authStyles}>
      <AuthShell
        organization={{
          registration: variant === 'registration',
          style: pageStyle,
          identity: (
            <div className={styles.identity}>
              <img
                key={logoUrl}
                className={styles.logo}
                src={logoUrl}
                alt={organization.name}
                onError={(event) => {
                  const image = event.currentTarget
                  if (image.getAttribute('src') !== '/icono.png')
                    image.src = '/icono.png'
                }}
              />
              {organization.id && (
                <div className={styles.name} aria-hidden>
                  {organization.name}
                </div>
              )}
              <EcosystemFlow selected={1} undulate />
            </div>
          ),
        }}
      >
        <div className={styles.content}>
          {isLoading ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-4">
              <Loader2
                className="h-8 w-8 animate-spin"
                style={{ color: primaryColor }}
                aria-hidden="true"
              />
              <p className="text-sm font-medium opacity-60">
                {t('actions.loading')}
              </p>
            </div>
          ) : null}

          {error && !isLoading ? (
            <div className="mb-5 flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-red-500" />
              <p className="text-sm font-medium text-red-500">{error}</p>
            </div>
          ) : null}

          {!isLoading ? children : null}
        </div>
      </AuthShell>
    </OrganizationAuthStylesProvider>
  )
}
