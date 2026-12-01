type OrganizationRouteRole = 'owner' | 'admin' | 'member' | string | null | undefined;

interface OrganizationRouteTarget {
  slug: string;
  role?: OrganizationRouteRole;
}

export function isOrganizationAdminRole(role: OrganizationRouteRole): boolean {
  return role === 'owner' || role === 'admin';
}

export function getOrganizationDashboardPath(organization: OrganizationRouteTarget): string {
  return isOrganizationAdminRole(organization.role)
    ? getOrganizationAdminDashboardPath(organization.slug)
    : getOrganizationUserDashboardPath(organization.slug);
}

export function getOrganizationAdminDashboardPath(organizationSlug: string): string {
  return `/${organizationSlug}/business-panel/dashboard`;
}

export function getOrganizationUserDashboardPath(organizationSlug: string): string {
  return `/${organizationSlug}/business-user/dashboard`;
}
