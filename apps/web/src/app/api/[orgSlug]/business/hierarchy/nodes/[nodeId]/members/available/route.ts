import { NextRequest, NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { logger } from '@/lib/utils/logger'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  listAvailableHierarchyUsers,
  normalizeHierarchyUserSearch,
} from '@/features/business-panel/services/business-hierarchy-users.server'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; nodeId: string }> },
) {
  try {
    const { orgSlug, nodeId } = await params
    const auth = await requireBusiness({ organizationSlug: orgSlug })
    if (auth instanceof NextResponse) return auth
    if (!auth.organizationId) {
      return NextResponse.json({ success: false, error: 'Organización no asignada' }, { status: 403 })
    }

    const search = normalizeHierarchyUserSearch(request.nextUrl.searchParams.get('query'))
    const includeCurrentMembers = request.nextUrl.searchParams.get('includeCurrentMembers') === 'true'
    const client = createAdminClient()
    const users = await listAvailableHierarchyUsers(
      client, auth.organizationId, nodeId, search, includeCurrentMembers,
    )

    if (!users) {
      return NextResponse.json({ success: false, error: 'Nodo no encontrado' }, { status: 404 })
    }
    return NextResponse.json({ success: true, users })
  } catch (error) {
    logger.error('Error consultando miembros disponibles:', error)
    return NextResponse.json({ success: false, error: 'Error al consultar miembros' }, { status: 500 })
  }
}
