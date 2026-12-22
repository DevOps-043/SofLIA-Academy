'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { OrganizationPicker } from './OrganizationPicker'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useOrganization } from '@/core/hooks/useOrganization'
import { useOrganizationContext } from '@/core/providers/OrganizationProvider'
import type { Organization } from '@/core/stores/organizationStore'
import { getOrganizationDashboardPath } from '@/core/utils/organizationNavigation'
import { AuthShell } from '../AuthShell'
import styles from './SelectOrganization.module.css'

export default function SelectOrganizationPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { t } = useTranslation('common')
  const { organizations: userOrganizations = [], isLoading } =
    useOrganizationContext()
  const { isHydrated, setCurrentOrganization } = useOrganization()
  const [selectedOrg, setSelectedOrg] = useState<string | null>(null)
  const [isNavigating, setIsNavigating] = useState(false)
  const redirectTo = searchParams.get('redirect') || '/dashboard'

  const handleSelectOrganization = useCallback(
    async (org: Organization) => {
      setSelectedOrg(org.id)
      setIsNavigating(true)
      setCurrentOrganization(org)

      let targetUrl = redirectTo
      if (targetUrl === '/dashboard' || targetUrl === '/') {
        targetUrl = getOrganizationDashboardPath(org)
      } else if (
        targetUrl.startsWith('/') &&
        !targetUrl.startsWith(`/${org.slug}`)
      ) {
        targetUrl = `/${org.slug}${targetUrl}`
      }

      router.push(targetUrl)
    },
    [redirectTo, router, setCurrentOrganization],
  )

  useEffect(() => {
    if (!isLoading && isHydrated && userOrganizations.length === 1) {
      void handleSelectOrganization(userOrganizations[0])
    }
  }, [handleSelectOrganization, isHydrated, isLoading, userOrganizations])

  useEffect(() => {
    if (!isLoading && isHydrated && userOrganizations.length === 0) {
      router.replace(redirectTo)
    }
  }, [isHydrated, isLoading, redirectTo, router, userOrganizations.length])

  return (
    <AuthShell>
      {isLoading || !isHydrated || userOrganizations.length <= 1 ? (
        <div className={styles.pending} role="status">
          <Loader2 className="h-7 w-7 animate-spin" aria-hidden />
          <p>
            {isLoading
              ? t('selectOrganization.loading')
              : t('selectOrganization.redirecting')}
          </p>
        </div>
      ) : (
        <OrganizationPicker
          userOrganizations={userOrganizations}
          isNavigating={isNavigating}
          selectedOrg={selectedOrg}
          handleSelectOrganization={handleSelectOrganization}
        />
      )}
    </AuthShell>
  )
}
