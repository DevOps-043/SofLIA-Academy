import { NextRequest, NextResponse } from 'next/server'
import { readBusinessCourseAnalytics } from '@/features/business-panel/services/business-course-analytics.server'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { createClient } from '@/lib/supabase/server'
import { logger } from '@/lib/utils/logger'

/**
 * GET /api/[orgSlug]/business/courses/[id]/analytics
 * Obtiene análisis detallado de un curso específico para la organización
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; id: string }> }
) {
  try {
    const { orgSlug, id: courseId } = await params

    const auth = await requireBusiness({ organizationSlug: orgSlug })
    if (auth instanceof NextResponse) return auth

    if (!auth.organizationId) {
      return NextResponse.json({
        success: false,
        error: 'Usuario no pertenece a ninguna organización'
      }, { status: 400 })
    }

    const supabase = await createClient()
    const analytics = await readBusinessCourseAnalytics(supabase, auth.organizationId, courseId)
    if (!analytics) {
      return NextResponse.json({ success: false, error: 'Curso no encontrado' }, { status: 404 })
    }

    return NextResponse.json(analytics, { headers: { 'Cache-Control': 'no-store, max-age=0' } })
  } catch (error) {
    logger.error('💥 Error in /api/[orgSlug]/business/courses/[id]/analytics:', error)
    return NextResponse.json({
      success: false,
      error: 'Error interno del servidor'
    }, { status: 500 })
  }
}
