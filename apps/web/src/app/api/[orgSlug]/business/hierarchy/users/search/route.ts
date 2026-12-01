import { NextRequest, NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { createAdminClient } from '@/lib/supabase/admin'
import { logger } from '@/lib/utils/logger'
import {
  normalizeHierarchyUserSearch,
  searchActiveHierarchyUsers,
} from '@/features/business-panel/services/business-hierarchy-users.server'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  try {
    const { orgSlug } = await params
    const auth = await requireBusiness({ organizationSlug: orgSlug })
    if (auth instanceof NextResponse) return auth
    if (!auth.organizationId) {
      return NextResponse.json({ error: 'Organización no asignada' }, { status: 403 })
    }

    const search = normalizeHierarchyUserSearch(request.nextUrl.searchParams.get('query'))
    const { data: users, error } = await searchActiveHierarchyUsers(
      createAdminClient(), auth.organizationId, search,
    )
    if (error) throw error
    return NextResponse.json({ users })
  } catch (error) {
    logger.error('Error buscando usuarios de la jerarquía:', error)
    return NextResponse.json({ error: 'Error al buscar usuarios' }, { status: 500 })
  }
}
