import { NextResponse } from 'next/server'
import { requireBusinessCourseCatalog } from '@/features/business-panel/services/business-course-catalog-auth.server'
import { createAdminClient } from '@/lib/supabase/admin'
import { businessCourseScope } from '@/features/business-panel/services/business-course-scope'
import { getCourseEnrollmentCounts } from '@/features/courses/services/course-enrollment-counts.server.service'
import { readAllSupabasePages } from '@/lib/api/pagination'
import { logger } from '@/lib/utils/logger'

export async function GET() {
  try {
    const auth = await requireBusinessCourseCatalog()
    if (auth instanceof NextResponse) return auth

    const supabase = createAdminClient()

    // Obtener todos los cursos activos
    const { data: courses, error: coursesError } = await readAllSupabasePages((from, to) => supabase
      .from('courses')
      .select(`
        id,
        title,
        description,
        category,
        level,
        instructor_id,
        duration_total_minutes,
        thumbnail_url,
        slug,
        is_active,
        price,
        average_rating,
        student_count,
        review_count,
        learning_objectives,
        created_at,
        updated_at,
        instructor:users!instructor_id (id, first_name, last_name, display_name, username, email)
      `)
      .eq('is_active', true)
      .or(businessCourseScope(auth.organizationId))
      .or('approval_status.eq.approved,approval_status.is.null')
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to))

    if (coursesError) {
      logger.error('Error fetching courses:', coursesError)
      return NextResponse.json({ 
        success: false,
        error: 'Error al obtener cursos',
        courses: []
      }, { status: 500 })
    }

    const enrollmentCounts = await getCourseEnrollmentCounts(
      supabase,
      (courses ?? []).map(course => course.id),
      auth.organizationId,
    )

    // Transformar datos
    const coursesWithInstructors = courses?.map(course => {
      const raw = course.instructor
      const instructor = {
        id: raw?.id ?? course.instructor_id,
        name: raw?.display_name ||
          `${raw?.first_name || ''} ${raw?.last_name || ''}`.trim() ||
          raw?.username || 'Instructor',
        email: raw?.email || '',
      }

      return {
        id: course.id,
        title: course.title,
        description: course.description,
        category: course.category,
        level: course.level,
        instructor: instructor,
        duration: course.duration_total_minutes,
        thumbnail_url: course.thumbnail_url,
        slug: course.slug,
        price: course.price,
        rating: course.average_rating || 0,
        student_count: enrollmentCounts.get(course.id) ?? 0,
        review_count: course.review_count || 0,
        learning_objectives: course.learning_objectives,
        created_at: course.created_at,
        updated_at: course.updated_at
      }
    }) || []

    return NextResponse.json({
      success: true,
      courses: coursesWithInstructors
    })
  } catch (error) {
    logger.error('💥 Error in /api/business/courses:', error)
    return NextResponse.json({
      success: false,
      error: 'Error al obtener cursos',
      courses: []
    }, { status: 500 })
  }
}
