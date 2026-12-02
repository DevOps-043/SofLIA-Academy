import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireAdmin } from '@/lib/auth/requireAdmin'
import { readAllSupabasePages, readSupabasePagesByIds, visitSupabasePages } from '@/lib/api/pagination'
import { cacheGet, cacheSet } from '@/lib/cache/ttlCache'
import { cacheHeaders } from '@/lib/utils/cache-headers'
import { logger } from '@/lib/utils/logger'

// Métricas AGREGADAS del dashboard: iguales para todos los admins y sin
// necesidad de frescura al segundo. La consulta subyacente es analítica y
// pesada (escanea varias tablas con filtros de fecha). Cachear el RESULTADO en
// servidor hace que la consulta corra a lo sumo una vez por ventana, en vez de
// en cada carga de cada admin. La autorización se sigue validando por request.
const OVERVIEW_CACHE_KEY = 'admin-user-stats:overview'
const OVERVIEW_CACHE_TTL_MS = 60_000
import {
  buildStudyMinutesByUser,
} from '../study-time'

interface OverviewStats {
  activeUsers30d: number
  completionRate: number
  studyHoursMonth: number
  certificatesMonth: number
  usersByOrganization: Array<{ name: string; count: number }>
  dailyActivity: Array<{ date: string; count: number }>
  progressDistribution: Array<{ range: string; count: number }>
  roleDistribution: Array<{ role: string; count: number }>
}

interface UserStatsOverviewRpcClient {
  rpc(
    fn: 'get_admin_user_stats_overview',
    args?: Record<string, never>,
  ): PromiseLike<{
    data: OverviewStats | null
    error: { message?: string } | null
  }>
}

export async function GET() {
  try {
    const auth = await requireAdmin()
    if (auth instanceof NextResponse) return auth

    const cached = cacheGet<OverviewStats>(OVERVIEW_CACHE_KEY)
    if (cached) {
      return NextResponse.json(cached, { headers: cacheHeaders.privateShort })
    }

    const overview = await computeOverviewStats()
    cacheSet(OVERVIEW_CACHE_KEY, overview, OVERVIEW_CACHE_TTL_MS)
    return NextResponse.json(overview, { headers: cacheHeaders.privateShort })
  } catch (error) {
    logger.error('Unexpected error in admin user stats overview route', { error })
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

async function computeOverviewStats(): Promise<OverviewStats> {
    const supabase = createAdminClient()
    const { data: rpcOverview, error: rpcError } = await (
      supabase as unknown as UserStatsOverviewRpcClient
    ).rpc('get_admin_user_stats_overview', {})

    if (!rpcError && rpcOverview) {
      return rpcOverview
    }

    if (rpcError) {
      logger.warn('Admin user stats overview RPC unavailable, using fallback', {
        error: rpcError.message,
      })
    }

    const now = new Date()
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()

    const orgMap = new Map<string, number>()
    const roleMap = new Map<string, number>()
    const dayMap = new Map<string, number>()
    let persistedStudyMinutes = 0
    const progressBuckets = [
      { range: '0%', min: 0, max: 0 },
      { range: '1-25%', min: 1, max: 25 },
      { range: '26-50%', min: 26, max: 50 },
      { range: '51-75%', min: 51, max: 75 },
      { range: '76-99%', min: 76, max: 99 },
      { range: '100%', min: 100, max: 100 },
    ]

    const [
      activeUsers, totalEnrollments, completedEnrollments, certificates, bucketCounts,
      studyError, orgError, activityError,
    ] = await Promise.all([
      supabase.from('users').select('id', { count: 'exact', head: true })
        .gte('last_login_at', thirtyDaysAgo),
      supabase.from('user_course_enrollments').select('enrollment_id', { count: 'exact', head: true }),
      supabase.from('user_course_enrollments').select('enrollment_id', { count: 'exact', head: true })
        .eq('enrollment_status', 'completed'),
      supabase.from('user_course_certificates').select('certificate_id', { count: 'exact', head: true })
        .gte('issued_at', monthStart),
      Promise.all(progressBuckets.map(bucket => supabase
        .from('user_course_enrollments').select('enrollment_id', { count: 'exact', head: true })
        .gte('overall_progress_percentage', bucket.min).lte('overall_progress_percentage', bucket.max))),
      visitSupabasePages((from, to) => supabase.from('daily_progress').select('study_minutes')
        .gte('progress_date', monthStart).order('id').range(from, to), rows => {
        for (const row of rows) persistedStudyMinutes += row.study_minutes ?? 0
      }),
      visitSupabasePages((from, to) => supabase.from('organization_users').select('role, organizations(name)')
        .eq('status', 'active').order('id').range(from, to), rows => {
        for (const row of rows) {
          const name = row.organizations?.name || 'Sin organización'
          const role = row.role || 'member'
          orgMap.set(name, (orgMap.get(name) ?? 0) + 1)
          roleMap.set(role, (roleMap.get(role) ?? 0) + 1)
        }
      }),
      visitSupabasePages((from, to) => supabase.from('daily_progress').select('progress_date')
        .gte('progress_date', thirtyDaysAgo.split('T')[0]).eq('had_activity', true)
        .order('id').range(from, to), rows => {
        for (const row of rows) dayMap.set(row.progress_date, (dayMap.get(row.progress_date) ?? 0) + 1)
      }),
    ])

    const error = activeUsers.error ?? totalEnrollments.error ?? completedEnrollments.error ??
      certificates.error ?? bucketCounts.find(result => result.error)?.error ??
      studyError ?? orgError ?? activityError
    if (error) throw error

    let totalMinutes = persistedStudyMinutes
    if (totalMinutes <= 0) {
      const [lessonProgress, lessonTracking] = await Promise.all([
        readAllSupabasePages((from, to) => supabase
          .from('user_lesson_progress')
          .select('user_id, lesson_id, time_spent_minutes, is_completed, lesson_status, completed_at')
          .or(`updated_at.gte.${monthStart},completed_at.gte.${monthStart},last_accessed_at.gte.${monthStart}`)
          .order('progress_id').range(from, to)),
        readAllSupabasePages((from, to) => supabase
          .from('lesson_tracking')
          .select('user_id, lesson_id, status, started_at, completed_at, t_lesson_minutes, t_video_minutes, t_materials_minutes')
          .or(`updated_at.gte.${monthStart},completed_at.gte.${monthStart},last_activity_at.gte.${monthStart},started_at.gte.${monthStart}`)
          .order('id').range(from, to)),
      ])
      if (lessonProgress.error) throw lessonProgress.error
      if (lessonTracking.error) throw lessonTracking.error

      const lessonIds = [
        ...lessonProgress.data.map(row => row.lesson_id),
        ...lessonTracking.data.map(row => row.lesson_id),
      ]
      const courseLessons = await readSupabasePagesByIds(lessonIds, (ids, from, to) => supabase
        .from('course_lessons').select('lesson_id, duration_seconds, total_duration_minutes')
        .in('lesson_id', ids).order('lesson_id').range(from, to))
      if (courseLessons.error) throw courseLessons.error

      totalMinutes = Array.from(buildStudyMinutesByUser({
        courseLessons: courseLessons.data,
        lessonProgress: lessonProgress.data,
        lessonTracking: lessonTracking.data,
      }).values()).reduce((sum, minutes) => sum + minutes, 0)
    }

    const enrolled = totalEnrollments.count ?? 0
    return {
      activeUsers30d: activeUsers.count ?? 0,
      completionRate: enrolled > 0 ? Math.round(((completedEnrollments.count ?? 0) / enrolled) * 100) : 0,
      studyHoursMonth: Math.round((totalMinutes / 60) * 10) / 10,
      certificatesMonth: certificates.count ?? 0,
      usersByOrganization: Array.from(orgMap, ([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      dailyActivity: Array.from(dayMap, ([date, count]) => ({ date, count }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      progressDistribution: progressBuckets.map(({ range }, index) => ({
        range, count: bucketCounts[index].count ?? 0,
      })),
      roleDistribution: Array.from(roleMap, ([role, count]) => ({ role, count }))
        .sort((a, b) => b.count - a.count),
    }
}
