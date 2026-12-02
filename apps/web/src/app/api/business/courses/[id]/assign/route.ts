import { NextRequest, NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/auth/requireBusiness'
import { createAdminClient } from '@/lib/supabase/admin'
import { logger } from '@/lib/utils/logger'
import { SubscriptionService } from '@/features/business-panel/services/subscription.service'
import { SessionService } from '@/features/auth/services/session.service'
import { readSupabasePagesByIds } from '@/lib/api/pagination'
import { apiError } from '@/lib/api/errors'
import { withZodBody } from '@/lib/api/with-validation'
import { courseAssignSchema, type CourseAssignBody } from './schema'

/**
 * POST /api/business/courses/[id]/assign
 * Asigna un curso a usuarios de la organización
 * Requiere: membresía activa Y que el usuario haya adquirido el curso primero
 */
async function handlePost(
  _request: NextRequest,
  body: CourseAssignBody,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireBusiness()
    if (auth instanceof NextResponse) return auth

    if (!auth.organizationId || !auth.isOrgAdmin) {
      return apiError(
        'COURSE_ASSIGNMENT_FORBIDDEN',
        'No tienes permisos para asignar cursos en esta organizacion',
        403,
      )
    }

    const { id: courseId } = await params
    const supabase = createAdminClient()

    // Obtener usuario autenticado
    const currentUser = await SessionService.getCurrentUser()
    if (!currentUser) {
      return apiError('UNAUTHENTICATED', 'No autenticado', 401)
    }

    // Obtener organizationId
    const organizationId = auth.organizationId

    // Validar que la organización tenga membresía activa
    const hasSubscription = await SubscriptionService.hasActiveSubscription(
      currentUser.id,
      organizationId,
    )
    if (!hasSubscription) {
      return apiError(
        'SUBSCRIPTION_REQUIRED',
        'Se requiere una membresía activa (Team/Enterprise) para asignar cursos',
        403,
      )
    }

    // Verificar que la organización haya adquirido el curso primero
    const { data: orgPurchase } = await supabase
      .from('organization_course_purchases')
      .select('purchase_id')
      .eq('organization_id', organizationId)
      .eq('course_id', courseId)
      .eq('access_status', 'active')
      .maybeSingle()

    if (!orgPurchase) {
      return apiError(
        'COURSE_PURCHASE_REQUIRED',
        'Tu organización debe adquirir el curso primero antes de poder asignarlo a usuarios',
        403,
      )
    }

    // Verificar que el curso exista y esté activo
    const { data: course, error: courseError } = await supabase
      .from('courses')
      .select('id, title')
      .eq('id', courseId)
      .eq('is_active', true)
      .eq('approval_status', 'approved')
      .single()

    if (courseError || !course) {
      logger.error('Error fetching course:', courseError)
      return apiError('COURSE_NOT_FOUND', 'Curso no encontrado', 404)
    }

    const { user_ids, due_date, start_date, approach, message } = body

    // Validar que todos los usuarios pertenezcan a la misma organización
    const { data: orgUsers, error: orgUsersError } = await readSupabasePagesByIds(user_ids, (ids, from, to) => supabase
      .from('organization_users')
      .select('user_id')
      .in('user_id', ids)
      .eq('organization_id', organizationId)
      .eq('status', 'active')
      .order('id')
      .range(from, to))

    if (orgUsersError) {
      logger.error('Error validating organization users:', orgUsersError)
      return apiError('VALIDATE_USERS_FAILED', 'Error al validar usuarios', 500)
    }

    if (!orgUsers || orgUsers.length !== user_ids.length) {
      return apiError(
        'INVALID_ORGANIZATION_USERS',
        'Algunos usuarios no pertenecen a tu organización o no están activos',
        400,
      )
    }

    // Validar que start_date <= due_date si ambos están presentes
    if (start_date && due_date) {
      const startDateObj = new Date(start_date)
      const dueDateObj = new Date(due_date)

      if (startDateObj > dueDateObj) {
        return apiError(
          'INVALID_DATE_RANGE',
          'La fecha de inicio no puede ser posterior a la fecha límite',
          400,
        )
      }
    }

    // Verificar que los usuarios no tengan ya el curso asignado
    const { data: existingAssignments, error: existingAssignmentsError } = await readSupabasePagesByIds(user_ids, (ids, from, to) => supabase
      .from('organization_course_assignments')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('course_id', courseId)
      .in('user_id', ids)
      .or('status.is.null,status.in.(assigned,in_progress)')
      .order('id')
      .range(from, to))
    if (existingAssignmentsError) throw existingAssignmentsError

    const existingUserIds = existingAssignments?.map((a) => a.user_id) || []
    const newUserIds = user_ids.filter((id) => !existingUserIds.includes(id))

    if (newUserIds.length === 0) {
      return apiError(
        'COURSE_ALREADY_ASSIGNED',
        'El curso ya está asignado a los usuarios seleccionados. Para quitar una asignación directa, haz clic en «Clic para quitar» junto al usuario y confirma los cambios.',
        400,
      )
    }

    const { data: existingEnrollments, error: existingEnrollmentsError } = await readSupabasePagesByIds(newUserIds, (ids, from, to) => supabase
      .from('user_course_enrollments')
      .select('user_id')
      .eq('course_id', courseId)
      .eq('organization_id', organizationId)
      .in('user_id', ids)
      .order('enrollment_id')
      .range(from, to))
    if (existingEnrollmentsError) throw existingEnrollmentsError
    const usersWithEnrollment = new Set(existingEnrollments.map(enrollment => enrollment.user_id))

    const now = new Date().toISOString()

    // Crear asignaciones para los usuarios que no tienen el curso
    const assignments = newUserIds.map((userId) => ({
      organization_id: organizationId,
      user_id: userId,
      course_id: courseId,
      assigned_by: currentUser.id,
      assigned_at: now,
      due_date: due_date || null,
      start_date: start_date || null,
      approach: approach || null,
      message: message && message.trim() ? message.trim() : null,
      status: 'assigned',
      completion_percentage: 0,
    }))

    const { data: createdAssignments, error: assignError } = await supabase
      .from('organization_course_assignments')
      .insert(assignments)
      .select()

    if (assignError || !createdAssignments) {
      logger.error('Error creating assignments:', assignError)
      return apiError('ASSIGN_COURSE_FAILED', 'Error al asignar el curso', 500)
    }

    const enrollmentsToCreate = newUserIds
      .filter((userId) => !usersWithEnrollment.has(userId))
      .map((userId) => ({
        user_id: userId,
        course_id: courseId,
        organization_id: organizationId,
        enrollment_status: 'active',
        overall_progress_percentage: 0,
        enrolled_at: now,
        started_at: now,
        last_accessed_at: now,
      }))

    if (enrollmentsToCreate.length > 0) {
      const { error: enrollError } = await supabase
        .from('user_course_enrollments')
        .insert(enrollmentsToCreate)

      if (enrollError) {
        logger.warn('Error creating enrollments:', enrollError)
        // No fallamos, solo lo registramos
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: `Curso asignado exitosamente a ${createdAssignments.length} usuario(s)`,
        data: {
          course_id: courseId,
          course_title: course.title,
          assigned_count: createdAssignments.length,
          already_assigned_count: existingUserIds.length,
          assignments: createdAssignments.map((a) => ({
            assignment_id: a.id,
            user_id: a.user_id,
          })),
        },
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      },
    )
  } catch (error) {
    logger.error('💥 Error in /api/business/courses/[id]/assign:', error)
    return apiError('ASSIGN_COURSE_FAILED', 'Error interno del servidor', 500)
  }
}

export const POST = withZodBody(courseAssignSchema, handlePost)
