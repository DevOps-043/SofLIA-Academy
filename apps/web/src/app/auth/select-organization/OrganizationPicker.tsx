'use client'
import { type CSSProperties, useState } from 'react'
import { motion } from 'motion/react'
import { ChevronRight, Loader2, Shield, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Organization } from '@/core/stores/organizationStore'
import { resolveOrganizationBrandColors } from '@/core/theme/organization-brand-colors'
import styles from './SelectOrganization.module.css'

function OrganizationLogo({ org }: { org: Organization }) {
  const [failed, setFailed] = useState<string[]>([])
  const src = [org.brandLogoUrl, org.logoUrl].find(
    (url) => url && !failed.includes(url),
  )
  return (
    <span className={styles.logoFrame} aria-hidden>
      {src ? (
        <img
          className={styles.logo}
          alt=""
          src={src}
          onError={() => setFailed((current) => [...current, src])}
        />
      ) : (
        <span className={styles.fallbackLogo}>
          {org.name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  )
}

export function OrganizationPicker({
  userOrganizations,
  selectedOrg,
  isNavigating,
  handleSelectOrganization,
}: {
  userOrganizations: Organization[]
  selectedOrg: string | null
  isNavigating: boolean
  handleSelectOrganization: (org: Organization) => void
}) {
  const { t } = useTranslation('common')
  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'owner':
        return t('selectOrganization.roles.owner')
      case 'admin':
        return t('selectOrganization.roles.admin')
      case 'member':
        return t('selectOrganization.roles.member')
      default:
        return role
    }
  }

  const getRoleIcon = (role: string) =>
    role === 'owner' || role === 'admin' ? (
      <Shield className="h-3 w-3" aria-hidden="true" />
    ) : (
      <Users className="h-3 w-3" aria-hidden="true" />
    )

  return (
    <div className={styles.content}>
      <header data-auth-header>
        <h1>{t('selectOrganization.title')}</h1>
        <p>
          {t('selectOrganization.subtitlePrefix')}{' '}
          <strong>{userOrganizations.length}</strong>{' '}
          {t('selectOrganization.subtitleSuffix')}
        </p>
      </header>

      <div className={styles.grid}>
        {userOrganizations.map((org, index) => {
          const isSelected = selectedOrg === org.id
          const colors = resolveOrganizationBrandColors(org)

          return (
            <motion.button
              key={org.id}
              style={
                {
                  '--primary': colors.hasBranding
                    ? colors.primaryColor
                    : 'var(--aqua)',
                  '--secondary': colors.hasBranding
                    ? colors.secondaryColor
                    : 'var(--aqua)',
                  '--accent': colors.hasBranding
                    ? colors.accentColor
                    : 'var(--aqua)',
                } as CSSProperties
              }
              aria-busy={isSelected}
              type="button"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.42,
                delay: Math.min(index * 0.06, 0.3),
              }}
              onClick={() => void handleSelectOrganization(org)}
              disabled={isNavigating}
              className={`${styles.card} ${
                isSelected ? styles.cardSelected : ''
              } ${isNavigating && !isSelected ? styles.cardDimmed : ''}`}
            >
              <OrganizationLogo org={org} />
              <span className={styles.action}>
                {isSelected && isNavigating ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <ChevronRight className="h-5 w-5" />
                )}
              </span>
              <span className={styles.cardBody}>
                <strong className={styles.cardTitle}>{org.name}</strong>
                <span className={styles.meta}>
                  <span className={styles.role}>
                    {getRoleIcon(org.role)}
                    {getRoleLabel(org.role)}
                  </span>
                  {org.slug && <span className={styles.slug}>/{org.slug}</span>}
                </span>
              </span>
            </motion.button>
          )
        })}
      </div>

      <p className={styles.footer}>{t('selectOrganization.footer')}</p>
    </div>
  )
}
