import { NextResponse } from 'next/server'
import { requireBusinessCourseCatalog } from '@/features/business-panel/services/business-course-catalog-auth.server'
import { readAllSupabasePages } from '@/lib/api/pagination'
import { createAdminClient } from '@/lib/supabase/admin'
import { logger } from '@/lib/utils/logger'

interface AssignedUser {
  user_id: string
  source: 'direct' | 'learning_path'
  learning_path_title?: string
}

/**
 * GET /api/[orgSlug]/business/courses/[id]/assigned-users
 * Obtiene los IDs de usuarios que ya tienen el curso asignado
 * (directamente, a través de un equipo, o a través de un learning path)
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ orgSlug: string; id: string }> }
) {
  try {
    const { orgSlug, id: courseId } = await params

    const auth = await requireBusinessCourseCatalog({ organizationSlug: orgSlug })
    if (auth instanceof NextResponse) return auth

    if (!auth.organizationId) {
      return NextResponse.json({
        success: false,
        error: 'No tienes una organización asignada'
      }, { status: 403 })
    }

    const supabase = createAdminClient()
    const organizationId = auth.organizationId
    const assignedUsersMap = new Map<string, AssignedUser>()

    logger.info(`🔍 [assigned-users] Checking course ${courseId} for org ${organizationId}`)

    // 1. Obtener usuarios con asignación directa
    const { data: directAssignments, error: directError } = await readAllSupabasePages((from, to) => supabase
      .from('organization_course_assignments')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('course_id', courseId)
      .or('status.is.null,status.in.(assigned,in_progress)')
      .order('id')
      .range(from, to))

    if (directError) {
      throw directError
    } else {
      logger.info(`📋 Direct assignments found: ${directAssignments?.length || 0}`)
      ;(directAssignments || []).forEach((a: { user_id: string }) => {
        assignedUsersMap.set(a.user_id, { user_id: a.user_id, source: 'direct' })
      })
    }

    // (Se eliminó la asignación por "equipo de trabajo": las tablas work_team_*
    // ya no existen. La asignación a nivel de organización llega por asignación
    // directa o por learning path.)

    // Una ruta activa asignada a la organización aplica a todos sus miembros activos.
    const { data: orgPath, error: orgPathError } = await supabase
      .from('organization_learning_path_assignments')
      .select('learning_paths!inner(title, learning_path_items!inner())')
      .eq('organization_id', organizationId)
      .eq('status', 'active')
      .eq('learning_paths.is_active', true)
      .eq('learning_paths.learning_path_items.course_id', courseId)
      .order('id')
      .limit(1)
      .maybeSingle()
    if (orgPathError) throw orgPathError

    if (orgPath) {
      const { data: members, error: membersError } = await readAllSupabasePages((from, to) => supabase
        .from('organization_users')
        .select('user_id')
        .eq('organization_id', organizationId)
        .eq('status', 'active')
        .order('id')
        .range(from, to))
      if (membersError) throw membersError

      const title = orgPath.learning_paths.title || 'Ruta de aprendizaje'
      for (const member of members) {
        if (assignedUsersMap.has(member.user_id)) continue
        assignedUsersMap.set(member.user_id, {
          user_id: member.user_id,
          source: 'learning_path',
          learning_path_title: title,
        })
      }
    }

    const { data: userPaths, error: userPathsError } = await readAllSupabasePages((from, to) => supabase
      .from('user_learning_path_assignments')
      .select('user_id, learning_paths!inner(title, learning_path_items!inner())')
      .eq('organization_id', organizationId)
      .eq('status', 'assigned')
      .eq('learning_paths.is_active', true)
      .eq('learning_paths.learning_path_items.course_id', courseId)
      .order('id')
      .range(from, to))
    if (userPathsError) throw userPathsError

    for (const assignment of userPaths) {
      if (assignedUsersMap.has(assignment.user_id)) continue
      assignedUsersMap.set(assignment.user_id, {
        user_id: assignment.user_id,
        source: 'learning_path',
        learning_path_title: assignment.learning_paths.title || 'Ruta de aprendizaje',
      })
    }

    const assignedUsers = Array.from(assignedUsersMap.values())
    const userIds = assignedUsers.map(u => u.user_id)

    logger.info(`✅ Total users with course ${courseId} assigned: ${userIds.length} (direct: ${assignedUsers.filter(u => u.source === 'direct').length}, learning_path: ${assignedUsers.filter(u => u.source === 'learning_path').length})`)

    return NextResponse.json({
      success: true,
      user_ids: userIds,
      assigned_users: assignedUsers
    }, {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      }
    })
  } catch (error) {
    logger.error('💥 Error in /api/[orgSlug]/business/courses/[id]/assigned-users:', error)
    return NextResponse.json({
      success: false,
      error: 'No se pudieron consultar las asignaciones del curso. Vuelve a abrir esta ventana para intentar de nuevo.',
      user_ids: [],
      assigned_users: []
    }, { status: 500 })
  }
}
