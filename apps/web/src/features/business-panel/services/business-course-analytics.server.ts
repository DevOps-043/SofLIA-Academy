import type { SupabaseClient } from '@supabase/supabase-js'

import { readAllSupabasePages, readSupabasePagesByIds } from '@/lib/api/pagination'
import type { Database } from '@/lib/supabase/types'

export async function readBusinessCourseAnalytics(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  courseId: string,
) {
  // Verificar que el curso existe y está activo
  const { data: course, error: courseError } = await supabase
    .from('courses')
    .select('id, title, slug, thumbnail_url, category, level')
    .eq('id', courseId)
    .eq('is_active', true)
    .single()

  if (courseError?.code === 'PGRST116') return null
  if (courseError) throw courseError
  if (!course) return null

  const { data: members, error: memberError } = await readAllSupabasePages((from, to) => supabase
    .from('organization_users')
    .select('user_id')
    .eq('organization_id', organizationId)
    .eq('status', 'active')
    .order('id')
    .range(from, to))
  if (memberError) throw memberError

  const orgUserIds = members.map(member => member.user_id)
  if (orgUserIds.length === 0) {
    return {
      success: true as const,
      course,
      stats: {
        total_assigned: 0, total_enrolled: 0, completed: 0,
        in_progress: 0, not_started: 0, average_progress: 0,
        average_time_minutes: 0, completion_rate: 0
      },
      engagement: {
        total_sessions: 0, average_session_duration: 0,
        retention_rate: 0, active_learners: 0
      },
      performance: {
        average_rating: 0, total_reviews: 0, average_completion_time_days: 0
      },
      progress_distribution: [],
      engagement_by_user: [],
      dropoff_analysis: { dropoff_points: [], average_dropoff_percentage: 0 }
    }
  }

  const [assignmentResult, enrollmentResult] = await Promise.all([
    readSupabasePagesByIds(orgUserIds, (ids, from, to) => supabase
      .from('organization_course_assignments')
      .select('id')
      .eq('course_id', courseId)
      .eq('organization_id', organizationId)
      .in('user_id', ids)
      .order('id')
      .range(from, to)),
    readSupabasePagesByIds(orgUserIds, (ids, from, to) => supabase
      .from('user_course_enrollments')
      .select('enrollment_id, user_id, enrollment_status, overall_progress_percentage, enrolled_at, started_at, completed_at, last_accessed_at')
      .eq('course_id', courseId)
      .eq('organization_id', organizationId)
      .in('user_id', ids)
      .order('enrollment_id')
      .range(from, to)),
  ])
  if (assignmentResult.error) throw assignmentResult.error
  if (enrollmentResult.error) throw enrollmentResult.error
  const { data: assignments } = assignmentResult
  const { data: enrollments } = enrollmentResult

  // Calcular estadísticas básicas
  const totalAssigned = assignments.length
  const totalEnrolled = enrollments.length
  const completed = enrollments.filter(e => e.enrollment_status === 'completed').length
  const inProgress = enrollments.filter(e =>
    e.enrollment_status === 'active' &&
    (e.overall_progress_percentage || 0) > 0 &&
    (e.overall_progress_percentage || 0) < 100
  ).length
  const notStarted = enrollments.filter(e =>
    e.enrollment_status === 'active' &&
    (e.overall_progress_percentage || 0) === 0
  ).length

  const progressValues = enrollments
    .map(e => e.overall_progress_percentage || 0)
    .filter(p => p > 0)
  const averageProgress = progressValues.length > 0
    ? Math.round(progressValues.reduce((a, b) => a + b, 0) / progressValues.length)
    : 0

  const timeValues = enrollments.flatMap(({ started_at, last_accessed_at }) => {
    if (!started_at || !last_accessed_at) return []
    return [Math.max(0, (Date.parse(last_accessed_at) - Date.parse(started_at)) / 60_000)]
  })

  const averageTimeMinutes = timeValues.length > 0
    ? Math.round(timeValues.reduce((a, b) => a + b, 0) / timeValues.length)
    : 0

  const completionRate = totalEnrolled > 0
    ? Math.round((completed / totalEnrolled) * 100)
    : 0

  const totalSessions = enrollments.length
  const activeLearners = enrollments.filter(e => {
    if (!e.last_accessed_at) return false
    const daysSinceAccess = (Date.now() - new Date(e.last_accessed_at).getTime()) / (1000 * 60 * 60 * 24)
    return daysSinceAccess <= 7
  }).length

  const averageSessionDuration = averageTimeMinutes > 0
    ? Math.round(averageTimeMinutes / totalSessions)
    : 0

  const retentionRate = totalEnrolled > 0
    ? Math.round((activeLearners / totalEnrolled) * 100)
    : 0

  const { data: reviews, error: reviewError } = await readAllSupabasePages((from, to) => supabase
    .from('course_reviews')
    .select('rating')
    .eq('course_id', courseId)
    .order('review_id')
    .range(from, to))
  if (reviewError) throw reviewError

  const averageRating = reviews.length > 0
    ? reviews.reduce((sum, r) => sum + (r.rating || 0), 0) / reviews.length
    : 0

  const completionTimes = enrollments.flatMap(({ completed_at, started_at }) => {
    if (!completed_at || !started_at) return []
    return [(Date.parse(completed_at) - Date.parse(started_at)) / 86_400_000]
  })

  const averageCompletionTimeDays = completionTimes.length > 0
    ? Math.round((completionTimes.reduce((a, b) => a + b, 0) / completionTimes.length) * 10) / 10
    : 0

  const progressDistribution = [
    { range: '0-20%', count: 0 },
    { range: '21-40%', count: 0 },
    { range: '41-60%', count: 0 },
    { range: '61-80%', count: 0 },
    { range: '81-100%', count: 0 }
  ]

  enrollments.forEach(enrollment => {
    const progress = enrollment.overall_progress_percentage || 0
    if (progress <= 20) progressDistribution[0].count++
    else if (progress <= 40) progressDistribution[1].count++
    else if (progress <= 60) progressDistribution[2].count++
    else if (progress <= 80) progressDistribution[3].count++
    else progressDistribution[4].count++
  })

  const engagementByUser = enrollments.map(enrollment => {
    const enrolledDate = enrollment.enrolled_at ? new Date(enrollment.enrolled_at) : new Date()
    const lastAccessDate = enrollment.last_accessed_at ? new Date(enrollment.last_accessed_at) : enrolledDate
    const daysActive = Math.max(0, Math.floor((lastAccessDate.getTime() - enrolledDate.getTime()) / (1000 * 60 * 60 * 24)))

    return {
      user_id: enrollment.user_id,
      progress_percentage: enrollment.overall_progress_percentage || 0,
      days_active: daysActive,
      status: enrollment.enrollment_status
    }
  })

  const [lessonResult, progressResult] = await Promise.all([
    readAllSupabasePages((from, to) => supabase
      .from('course_lessons')
      .select('lesson_id, lesson_title, course_modules!inner()')
      .eq('course_modules.course_id', courseId)
      .order('lesson_order_index', { ascending: true })
      .order('lesson_id')
      .range(from, to)),
    readSupabasePagesByIds(enrollments.map(enrollment => enrollment.enrollment_id), (ids, from, to) => supabase
      .from('user_lesson_progress')
      .select('lesson_id, is_completed, video_progress_percentage')
      .eq('organization_id', organizationId)
      .in('enrollment_id', ids)
      .order('progress_id')
      .range(from, to)),
  ])
  if (lessonResult.error) throw lessonResult.error
  if (progressResult.error) throw progressResult.error

  const dropoffCountByLesson = new Map<string, number>()
  for (const row of progressResult.data) {
    if (!row.is_completed && (row.video_progress_percentage ?? 0) < 50) {
      dropoffCountByLesson.set(row.lesson_id, (dropoffCountByLesson.get(row.lesson_id) ?? 0) + 1)
    }
  }
  const dropoffPoints = lessonResult.data.flatMap(lesson => {
    const count = dropoffCountByLesson.get(lesson.lesson_id) ?? 0
    return count > 0 ? [{
      lesson_id: lesson.lesson_id,
      lesson_title: lesson.lesson_title || 'Lección sin título',
      dropoff_count: count,
    }] : []
  })

  const sortedDropoffPoints = dropoffPoints
    .sort((a, b) => b.dropoff_count - a.dropoff_count)
    .slice(0, 5)

  const averageDropoffPercentage = enrollments.length > 0
    ? Math.round((sortedDropoffPoints.reduce((sum, p) => sum + p.dropoff_count, 0) / enrollments.length) * 100)
    : 0

  return {
    success: true as const,
    course,
    stats: {
      total_assigned: totalAssigned,
      total_enrolled: totalEnrolled,
      completed: completed,
      in_progress: inProgress,
      not_started: notStarted,
      average_progress: averageProgress,
      average_time_minutes: averageTimeMinutes,
      completion_rate: completionRate
    },
    engagement: {
      total_sessions: totalSessions,
      average_session_duration: averageSessionDuration,
      retention_rate: retentionRate,
      active_learners: activeLearners
    },
    performance: {
      average_rating: Math.round(averageRating * 10) / 10,
      total_reviews: reviews.length,
      average_completion_time_days: averageCompletionTimeDays
    },
    progress_distribution: progressDistribution,
    engagement_by_user: engagementByUser,
    dropoff_analysis: {
      dropoff_points: sortedDropoffPoints,
      average_dropoff_percentage: averageDropoffPercentage
    }
  }
}
