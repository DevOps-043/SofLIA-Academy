'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  PartyPopper,
  Shield,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react'
import { AuthShell } from '@/app/auth/AuthShell'
import { OrganizationAuthLayout } from '@/features/auth/components/OrganizationAuth/OrganizationAuthLayout'
import styles from './Invitation.module.css'
import { SocialLoginButtons } from '@/features/auth/components/SocialLoginButtons/SocialLoginButtons'
import { useAuth } from '@/features/auth/hooks/useAuth'
import {
  getInvitationErrorTranslationKey,
  getInvitationRoleTranslationKey,
} from '@/features/auth/services/invitation-i18n.service'
import { useLanguage } from '@/core/providers/I18nProvider'

interface InviteData {
  id: string
  name: string
  role: string
  remainingUses: number
  expiresAt: string
}

interface OrganizationData {
  id: string
  name: string
  slug: string
  logoUrl: string | null
  primaryColor: string | null
  accentColor: string | null
  googleLoginEnabled?: boolean
  microsoftLoginEnabled?: boolean
}

interface InviteResponse {
  success: boolean
  valid: boolean
  invite?: InviteData
  organization?: OrganizationData
  error?: string
  reason?: string
}

type PageState = 'loading' | 'valid' | 'invalid' | 'error'

function InvitationShell({
  organization,
  children,
}: {
  organization: OrganizationData | null
  children: ReactNode
}) {
  if (!organization) return <AuthShell>{children}</AuthShell>
  return (
    <OrganizationAuthLayout
      organization={{
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        logo_url: organization.logoUrl,
        brand_color_primary: organization.primaryColor,
        login_styles: organization.accentColor
          ? { accent_color: organization.accentColor }
          : undefined,
      }}
    >
      {children}
    </OrganizationAuthLayout>
  )
}

export default function InvitePage() {
  const params = useParams()
  const router = useRouter()
  const { t } = useTranslation('common')
  const { language } = useLanguage()
  const token = params?.token as string
  const { user, loading: authLoading, refreshUser } = useAuth()

  const [pageState, setPageState] = useState<PageState>('loading')
  const [invite, setInvite] = useState<InviteData | null>(null)
  const [organization, setOrganization] = useState<OrganizationData | null>(
    null,
  )
  const [errorKey, setErrorKey] = useState('')
  const [errorReason, setErrorReason] = useState('')
  const [accepting, setAccepting] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [alreadyMember, setAlreadyMember] = useState(false)
  const [acceptedOrgSlug, setAcceptedOrgSlug] = useState<string | null>(null)
  const [actionErrorKey, setActionErrorKey] = useState('')

  useEffect(() => {
    if (!token) {
      setPageState('invalid')
      setErrorKey('auth.invitation.errors.missingToken')
      return
    }

    const validateToken = async () => {
      try {
        const response = await fetch(`/api/invite/${token}`)
        const data: InviteResponse = await response.json()

        if (data.success && data.valid && data.invite && data.organization) {
          setInvite(data.invite)
          setOrganization(data.organization)
          setPageState('valid')
          return
        }

        setErrorKey(
          getInvitationErrorTranslationKey({
            error: data.error,
            reason: data.reason,
          }),
        )
        setErrorReason(data.reason || 'unknown')
        setPageState('invalid')
      } catch {
        setErrorKey('auth.invitation.errors.verifyFailed')
        setPageState('error')
      }
    }

    void validateToken()
  }, [token])

  const handleCreateAccount = () => {
    if (organization?.slug) {
      router.push(`/auth/${organization.slug}/register?bulk_token=${token}`)
    }
  }

  const handleLogin = () => {
    if (organization?.slug) {
      router.push(`/auth/${organization.slug}?bulk_token=${token}`)
    }
  }

  const handleAcceptInvite = async () => {
    if (!user?.id || !token) return

    setAccepting(true)
    setActionErrorKey('')
    try {
      const response = await fetch(`/api/invite/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id }),
        credentials: 'same-origin',
      })
      const data = await response.json()

      if (data.success) {
        setAlreadyMember(Boolean(data.alreadyMember))
        setAccepted(true)
        setAcceptedOrgSlug(data.organizationSlug)
      } else if (response.status === 401 || response.status === 403) {
        await refreshUser()
        setActionErrorKey(
          getInvitationErrorTranslationKey({ error: data.error }),
        )
      } else {
        setErrorKey(getInvitationErrorTranslationKey({ error: data.error }))
        setPageState('invalid')
      }
    } catch {
      setErrorKey('auth.invitation.errors.acceptConnection')
      setPageState('error')
    } finally {
      setAccepting(false)
    }
  }

  if (pageState === 'loading' || authLoading) {
    return (
      <AuthShell
        organization={{ identity: null, style: {}, registration: false }}
      >
        <div className={styles.pending} role="status">
          <Loader2 className="h-7 w-7 animate-spin" aria-hidden />
          {t('auth.invitation.verifying')}
        </div>
      </AuthShell>
    )
  }

  if (accepted) {
    return (
      <InvitationShell organization={organization}>
        <div className={styles.content}>
          <header data-auth-header>
            <span className={styles.iconBadge}>
              {alreadyMember ? (
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              ) : (
                <PartyPopper className="h-6 w-6" aria-hidden="true" />
              )}
            </span>
            <h1>
              {alreadyMember
                ? t('auth.invitation.alreadyMemberTitle')
                : t('auth.invitation.acceptedTitle')}
            </h1>
            <p className={styles.subtitle}>
              {alreadyMember
                ? t('auth.invitation.alreadyMemberDescriptionPrefix')
                : t('auth.invitation.acceptedDescriptionPrefix')}{' '}
              <strong>{organization?.name}</strong>
            </p>
          </header>
          <button
            type="button"
            onClick={() =>
              router.push(
                acceptedOrgSlug
                  ? `/${acceptedOrgSlug}/business-user/dashboard`
                  : '/',
              )
            }
            data-auth-primary
            className={styles.primaryButton}
          >
            {t('auth.invitation.goToDashboard')}
          </button>
        </div>
      </InvitationShell>
    )
  }

  if (pageState === 'invalid' || pageState === 'error') {
    const errorIcons: Record<string, ReactNode> = {
      expired: <Clock className="h-6 w-6" />,
      exhausted: <Users className="h-6 w-6" />,
      not_found: <XCircle className="h-6 w-6" />,
      paused: <AlertTriangle className="h-6 w-6" />,
      inactive: <AlertTriangle className="h-6 w-6" />,
    }

    return (
      <InvitationShell organization={organization}>
        <div className={styles.content}>
          <header data-auth-header>
            <span className={styles.iconBadge}>
              {errorIcons[errorReason] || <XCircle className="h-6 w-6" />}
            </span>
            <h1>{t('auth.invitation.unavailableTitle')}</h1>
            <p className={styles.subtitle}>
              {t(errorKey || 'auth.invitation.errors.invalid')}
            </p>
          </header>
          <a href="/auth" className={styles.backLink}>
            {t('auth.invitation.goToLogin')}
          </a>
        </div>
      </InvitationShell>
    )
  }

  const dateLocaleByLanguage = {
    en: 'en-US',
    es: 'es-ES',
    pt: 'pt-BR',
  } as const
  const expiresDate = invite?.expiresAt
    ? new Date(invite.expiresAt).toLocaleDateString(
        dateLocaleByLanguage[language],
        {
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        },
      )
    : null

  return (
    <InvitationShell organization={organization}>
      <div className={styles.content}>
        <header data-auth-header>
          <span className={styles.iconBadge}>
            <UserPlus className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1>{t('auth.invitation.title')}</h1>
          <p className={styles.subtitle}>
            {t('auth.invitation.organizationInviteDescription')}
          </p>
        </header>

        <div className={styles.details}>
          <div className={styles.detailsRow}>
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            <span>{t('auth.invitation.valid')}</span>
          </div>

          <div className={styles.detailsRow}>
            <Shield className="h-5 w-5" aria-hidden="true" />
            <div className="flex items-center gap-2">
              <span>{t('auth.invitation.assignedRole')}</span>
              <span className={styles.role}>
                {t(getInvitationRoleTranslationKey(invite?.role))}
              </span>
            </div>
          </div>

          {invite?.remainingUses !== undefined && (
            <div className={styles.detailsRow}>
              <Users className="h-5 w-5" aria-hidden="true" />
              <span>
                {t('auth.invitation.remainingUses', {
                  count: invite.remainingUses,
                })}
              </span>
            </div>
          )}

          {expiresDate && (
            <div className={styles.detailsRow}>
              <Clock className="h-5 w-5" aria-hidden="true" />
              <span>
                {t('auth.invitation.validUntil', { date: expiresDate })}
              </span>
            </div>
          )}
        </div>

        <div className={styles.actions}>
          {actionErrorKey ? (
            <p className={styles.alert} role="alert">
              {t(actionErrorKey)}
            </p>
          ) : null}
          {user ? (
            <>
              <div className={styles.status}>
                <div className="flex h-9 w-9 flex-none items-center justify-center rounded-full border text-sm font-bold">
                  {user.first_name?.[0] ||
                    user.email?.[0]?.toUpperCase() ||
                    'U'}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {user.display_name || user.email}
                  </p>
                  <p className="truncate text-xs">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleAcceptInvite}
                disabled={accepting}
                data-auth-primary
                aria-busy={accepting}
                className={styles.primaryButton}
              >
                {accepting ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" />
                )}
                {accepting
                  ? t('auth.invitation.joining')
                  : t('auth.invitation.acceptAndJoin')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleCreateAccount}
                data-auth-primary
                className={styles.primaryButton}
              >
                <UserPlus className="h-5 w-5" />
                {t('auth.invitation.createAccountAndJoin')}
              </button>
              <button
                type="button"
                onClick={handleLogin}
                className={styles.secondaryButton}
              >
                <LogIn className="h-5 w-5" />
                {t('auth.invitation.alreadyHaveAccount')}
              </button>

              {organization &&
                (organization.googleLoginEnabled ||
                  organization.microsoftLoginEnabled) && (
                  <SocialLoginButtons
                    googleEnabled={organization.googleLoginEnabled}
                    microsoftEnabled={organization.microsoftLoginEnabled}
                    organizationSlug={organization.slug}
                    organizationId={organization.id}
                    bulkInviteToken={token}
                  />
                )}
            </>
          )}
        </div>

        <p className={styles.notice}>{t('auth.invitation.termsNotice')}</p>
      </div>
    </InvitationShell>
  )
}
