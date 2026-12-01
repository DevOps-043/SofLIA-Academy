import { NextRequest, NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { listPendingBusinessJoinRequests } from '@/features/business-panel/services/business-join-requests.server'
import { createClient } from '@/lib/supabase/server'
import { logger } from '@/lib/logger'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> }
) {
  const { orgSlug } = await params
  const auth = await requireBusiness({ organizationSlug: orgSlug })
  if (auth instanceof NextResponse) return auth

  try {
    if (!auth.isOrgAdmin) {
      return NextResponse.json(
        { success: false, error: 'Se requiere rol de administrador u owner.' },
        { status: 403 }
      )
    }

    if (!auth.organizationId) {
      return NextResponse.json(
        { success: false, error: 'No se encontró organización.' },
        { status: 400 }
      )
    }

    const supabase = await createClient()

    const { data: requests, error } = await listPendingBusinessJoinRequests(
      supabase, auth.organizationId,
    )

    if (error) {
      logger.error('Error fetching join requests:', error)
      return NextResponse.json(
        { success: false, error: 'Error al obtener las solicitudes.' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      requests,
      count: requests.length,
    })
  } catch (error) {
    logger.error('Error in GET /api/[orgSlug]/business/join-requests:', error instanceof Error ? error : undefined)
    return NextResponse.json(
      { success: false, error: 'Error interno del servidor.' },
      { status: 500 }
    )
  }
}
