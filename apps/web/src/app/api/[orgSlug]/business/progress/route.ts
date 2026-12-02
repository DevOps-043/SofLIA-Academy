import { NextRequest, NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { createClient } from '@/lib/supabase/server'
import { logger } from '@/lib/utils/logger'
import { readAllSupabasePages, readSupabasePagesByIds } from '@/lib/api/pagination'

/**
 * GET /api/[orgSlug]/business/progress
 * Obtiene estadísticas de progreso del equipo de la organización
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> }
) {
  try {
    const { orgSlug } = await params
    const auth = await requireBusiness({ organizationSlug: orgSlug })
    if (auth instanceof NextResponse) return auth

    const { organizationId } = auth
    if (!organizationId) {
      return NextResponse.json({
        success: false,
        error: 'No tienes una organización asignada'
      }, { status: 403 })
    }

    const supabase = await createClient()

    const { data: members, error: memberError } = await readAllSupabasePages((from, to) => supabase
      .from('organization_users')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('status', 'active')
      .order('id')
      .range(from, to))
    if (memberError) throw memberError

    const userIds = [...new Set(members.map(member => member.user_id))]

    if (userIds.length === 0) {
      return NextResponse.json({
        success: true,
        stats: { total_users: 0, total_courses_assigned: 0, completed_courses: 0, average_progress: 0, total_time_spent_hours: 0, completion_rate: 0 },
        courses: [],
        users: [],
        charts: { distribution: [], progress_by_course: [], progress_by_user: [], completion_trends: [], time_by_course: [] }
      })
    }

    const [assignmentResult, enrollmentResult, progressResult] = await Promise.all([
      readSupabasePagesByIds(userIds, (ids, from, to) => supabase
        .from('organization_course_assignments')
        .select('status')
        .eq('organization_id', organizationId)
        .in('user_id', ids)
        .order('id')
        .range(from, to)),
      readSupabasePagesByIds(userIds, (ids, from, to) => supabase
        .from('user_course_enrollments')
        .select('overall_progress_percentage')
        .eq('organization_id', organizationId)
        .in('user_id', ids)
        .order('enrollment_id')
        .range(from, to)),
      readSupabasePagesByIds(userIds, (ids, from, to) => supabase
        .from('user_lesson_progress')
        .select('time_spent_minutes')
        .eq('organization_id', organizationId)
        .in('user_id', ids)
        .order('progress_id')
        .range(from, to)),
    ])
    if (assignmentResult.error) throw assignmentResult.error
    if (enrollmentResult.error) throw enrollmentResult.error
    if (progressResult.error) throw progressResult.error

    const { data: assignments } = assignmentResult
    const { data: enrollments } = enrollmentResult
    const { data: lessonProgress } = progressResult
    const totalUsers = userIds.length
    const totalCoursesAssigned = assignments.length
    const completedAssignments = assignments.filter(assignment => assignment.status === 'completed').length
    const progressSum = enrollments.reduce((sum, enrollment) => sum + (Number(enrollment.overall_progress_percentage) || 0), 0)
    const averageProgress = enrollments.length > 0 ? progressSum / enrollments.length : 0
    const totalTimeSpentMinutes = lessonProgress.reduce((sum, progress) => sum + (progress.time_spent_minutes || 0), 0)
    const totalTimeSpentHours = Math.round((totalTimeSpentMinutes / 60) * 10) / 10

    // Preparar respuesta final (Estructura de dashboard)
    return NextResponse.json({
      success: true,
      stats: {
        total_users: totalUsers,
        total_courses_assigned: totalCoursesAssigned,
        completed_courses: completedAssignments,
        average_progress: Math.round(averageProgress * 10) / 10,
        total_time_spent_hours: totalTimeSpentHours,
        completion_rate: totalCoursesAssigned > 0 ? Math.round((completedAssignments / totalCoursesAssigned) * 100 * 10) / 10 : 0
      }
    })
  } catch (error) {
    logger.error('💥 Error in /api/[orgSlug]/business/progress:', error)
    return NextResponse.json({ success: false, error: 'Error interno' }, { status: 500 })
  }
}
