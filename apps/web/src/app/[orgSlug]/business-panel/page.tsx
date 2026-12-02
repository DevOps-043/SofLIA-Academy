import { redirect } from 'next/navigation'
import { getOrganizationAdminDashboardPath } from '@/core/utils/organizationNavigation'

interface Props {
  params: Promise<{ orgSlug: string }>
}

export default async function BusinessPanelRootPage({ params }: Props) {
  const { orgSlug } = await params
  redirect(getOrganizationAdminDashboardPath(orgSlug))
}
