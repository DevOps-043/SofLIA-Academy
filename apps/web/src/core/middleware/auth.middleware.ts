import { NextRequest, NextResponse } from 'next/server';
import { isOrganizationAdminRole } from '../utils/organizationNavigation';
import { createAdminClient } from '../../lib/supabase/admin';
import { buildAccessFailureResponse, createForbiddenResponse } from './auth.responses';
import { validateRoleAccess } from './auth.validation';
import {
  VALID_ROLES,
  ROLE_ROUTES,
  type SecurityEvent,
  type ValidRole,
} from './auth.types';

export { validateRoleAccess } from './auth.validation';
export { VALID_ROLES, ROLE_ROUTES };
export type { SecurityEvent, ValidRole };

export async function validateAdminAccess(
  request: NextRequest,
  preResolvedUserId?: string | null,
): Promise<NextResponse | null> {
  const result = await validateRoleAccess(request, 'Administrador', preResolvedUserId);
  return result.isValid ? null : buildAccessFailureResponse(request, result);
}

export async function validateInstructorAccess(
  request: NextRequest,
  preResolvedUserId?: string | null,
): Promise<NextResponse | null> {
  const result = await validateRoleAccess(request, undefined, preResolvedUserId);

  if (!result.isValid) {
    return buildAccessFailureResponse(request, result);
  }

  return result.role === 'Instructor' || result.role === 'Administrador'
    ? null
    : createForbiddenResponse(request);
}

export async function validateUserAccess(
  request: NextRequest,
  preResolvedUserId?: string | null,
): Promise<NextResponse | null> {
  const result = await validateRoleAccess(request, undefined, preResolvedUserId);
  return result.isValid ? null : buildAccessFailureResponse(request, result);
}

export async function validateBusinessAccess(
  request: NextRequest,
  preResolvedUserId?: string | null,
  organizationSlug?: string,
): Promise<NextResponse | null> {
  const result = await validateRoleAccess(request, undefined, preResolvedUserId);

  if (!result.isValid) {
    return buildAccessFailureResponse(request, result);
  }

  const isPlatformAdmin = result.role === 'Administrador';
  if (!isPlatformAdmin && result.role !== 'Business') {
    return createForbiddenResponse(request);
  }

  if (!organizationSlug) return null;
  if (!result.userId) return createForbiddenResponse(request);

  // A Business account can have a different membership role in each organization.
  const { data: membership, error } = await createAdminClient()
    .from('organization_users')
    .select('role, status, organizations!inner(slug)')
    .eq('user_id', result.userId)
    .eq('organizations.slug', organizationSlug)
    .eq('organizations.is_active', true)
    .maybeSingle();

  if (membership?.status === 'suspended') {
    return NextResponse.redirect(new URL(`/${organizationSlug}/suspended`, request.url));
  }

  if (isPlatformAdmin || (!error && membership?.status === 'active' && isOrganizationAdminRole(membership.role))) {
    return null;
  }

  return createForbiddenResponse(request);
}
