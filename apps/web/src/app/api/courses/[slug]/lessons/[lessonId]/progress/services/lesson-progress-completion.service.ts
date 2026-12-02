import { createClient } from '@/lib/supabase/server'
import type { createAdminClient } from '@/lib/supabase/admin'
import { calculateCourseProgress } from '@/lib/utils/lesson-progress'
import { computeLessonActivityProgress } from '@/features/courses/services/activity-submission.server.service'
import { ensureCourseEnrollmentScope } from '@/features/courses/services/course-enrollment.server.service'
import { fetchRequiredLessonQuizStatus } from '@/features/courses/services/quiz/required-quiz-status.service'
import type { GenerationState } from '@/features/notebook/types'
import { logger } from '@/lib/utils/logger'
import {
  LessonProgressError,
  sortLessonsForCourse,
} from './lesson-progress.shared'

type SupabaseServerClient =
  | Awaited<ReturnType<typeof createClient>>
  | ReturnType<typeof createAdminClient>

interface CourseRow {
  id: string
  title: string
  instructor_id: string | null
}

interface ModuleRow {
  module_id: string
  module_order_index: number
}

interface LessonRow {
  lesson_id: string
  lesson_title: string | null
  lesson_order_index: number
  module_id: string
  module_order_index: number
}

interface ProgressSummaryRow {
  lesson_id: string
  video_progress_percentage: number | null
  quiz_passed: boolean | null
}

type LessonProgressSideEffectHandler = (
  completionContext: {
    supabase: SupabaseServerClient
    userId: string
    courseId: string
    enrollmentId: string
    courseTitle: string
    lessonId: string
    lessonTitle?: string | null
    instructorId?: string | null
    organizationId?: string | null
    wasCompleted: boolean
    now: string
  },
  overallProgress: number,
) => Promise<{ lesson?: GenerationState; compendium?: GenerationState }>

async function runLessonProgressSideEffects(
  completionContext: {
    supabase: SupabaseServerClient
    userId: string
    courseId: string
    enrollmentId: string
    courseTitle: string
    lessonId: string
    lessonTitle?: string | null
    instructorId?: string | null
    organizationId?: string | null
    wasCompleted: boolean
    now: string
  },
  overallProgress: number,
): Promise<{ lesson?: GenerationState; compendium?: GenerationState }> {
  try {
    const { triggerLessonProgressSideEffects } = await import(
      './lesson-progress-side-effects.service'
    ) as {
      triggerLessonProgressSideEffects: LessonProgressSideEffectHandler
    }
    return await triggerLessonProgressSideEffects(
      completionContext,
      overallProgress,
    )
  } catch (error) {
    logger.error('Notebook generation enqueue failed after lesson completion', {
      courseId: completionContext.courseId,
      error: error instanceof Error ? error.message : error,
      lessonId: completionContext.lessonId,
      userId: completionContext.userId,
    })
    return {}
  }
}

async function ensureEnrollment(
  supabase: SupabaseServerClient,
  userId: string,
  courseId: string,
  organizationId?: string | null,
) {
  const enrollment = await ensureCourseEnrollmentScope(
    supabase,
    userId,
    courseId,
    organizationId,
  )

  if (enrollment) {
    return enrollment
  }

  throw new LessonProgressError(
    'ENROLLMENT_SCOPE_FORBIDDEN',
    organizationId ? 403 : 404,
    organizationId
      ? 'No tienes acceso a este curso dentro de esta organizacion'
      : 'No estas inscrito en este curso',
  )
}

interface CourseWithLessonsRow extends CourseRow {
  course_modules: Array<
    ModuleRow & {
      course_lessons: Array<Omit<LessonRow, 'module_order_index'>> | null
    }
  > | null
}

async function loadCourseAndLessons(
  supabase: SupabaseServerClient,
  slug: string,
) {
  // Hot path: one round-trip for course + published modules + published
  // lessons (was 3 sequential queries). Final ordering is applied by
  // sortLessonsForCourse, so no nested ordering is needed.
  const { data, error: courseError } = await supabase
    .from('courses')
    .select(
      'id, title, instructor_id, course_modules(module_id, module_order_index, course_lessons(lesson_id, lesson_title, lesson_order_index, module_id))',
    )
    .eq('slug', slug)
    .eq('course_modules.is_published', true)
    .eq('course_modules.course_lessons.is_published', true)
    .single()

  if (courseError || !data) {
    throw new LessonProgressError(
      'COURSE_NOT_FOUND',
      404,
      'Curso no encontrado',
    )
  }

  const course = data as unknown as CourseWithLessonsRow
  const modules = course.course_modules ?? []

  if (modules.length === 0) {
    throw new LessonProgressError(
      'COURSE_HAS_NO_MODULES',
      404,
      'El curso no tiene modulos',
    )
  }

  const lessons = modules.flatMap((module) =>
    (module.course_lessons ?? []).map((lesson) => ({
      ...lesson,
      module_order_index: module.module_order_index || 0,
    })),
  )

  if (lessons.length === 0) {
    throw new LessonProgressError(
      'COURSE_HAS_NO_LESSONS',
      404,
      'El curso no tiene lecciones',
    )
  }

  return {
    course: {
      id: course.id,
      title: course.title,
      instructor_id: course.instructor_id,
    } satisfies CourseRow,
    lessons: sortLessonsForCourse(lessons),
  }
}

async function validatePreviousLessonCompletion(
  supabase: SupabaseServerClient,
  enrollmentId: string,
  lessons: LessonRow[],
  lessonIndex: number,
) {
  if (lessonIndex <= 0) {
    return
  }

  const previousLesson = lessons[lessonIndex - 1]
  const { data: previousProgress } = await supabase
    .from('user_lesson_progress')
    .select('is_completed')
    .eq('enrollment_id', enrollmentId)
    .eq('lesson_id', previousLesson.lesson_id)
    .single()

  if (!previousProgress?.is_completed) {
    throw new LessonProgressError(
      'PREVIOUS_LESSON_NOT_COMPLETED',
      400,
      'Debes completar la leccion anterior antes de completar esta',
    )
  }
}

async function validateRequiredQuizzes(
  supabase: SupabaseServerClient,
  userId: string,
  lessonId: string,
  enrollmentId: string,
) {
  const quizStatus = await fetchRequiredLessonQuizStatus(supabase, {
    enrollmentId,
    lessonId,
    userId,
  })

  if (!quizStatus.hasRequiredQuizzes || quizStatus.allQuizzesPassed) {
    return
  }

  throw new LessonProgressError(
    'REQUIRED_QUIZ_NOT_PASSED',
    400,
    'Hace falta realizar actividad',
    {
      totalRequired: quizStatus.totalRequiredQuizzes,
      passed: quizStatus.passedQuizzes,
      message: `Debes completar y aprobar todos los quizzes obligatorios (${quizStatus.passedQuizzes}/${quizStatus.totalRequiredQuizzes} completados)`,
    },
  )
}

async function validateRequiredActivities(
  supabase: SupabaseServerClient,
  userId: string,
  courseId: string,
  courseTitle: string,
  instructorId: string | null,
  lessonId: string,
  enrollmentId: string,
  organizationId: string | null,
) {
  const activityProgress = await computeLessonActivityProgress(supabase, {
    courseId,
    courseTitle,
    enrollmentId,
    instructorId,
    lessonId,
    organizationId,
    userId,
  })

  if (
    activityProgress.requiredActivitiesTotal === 0 ||
    activityProgress.requiredActivitiesCompleted >=
      activityProgress.requiredActivitiesTotal
  ) {
    return
  }

  throw new LessonProgressError(
    'REQUIRED_ACTIVITY_NOT_COMPLETED',
    400,
    'Hace falta realizar actividad',
    {
      totalRequired: activityProgress.requiredActivitiesTotal,
      passed: activityProgress.requiredActivitiesCompleted,
      message: `Debes completar todas las actividades obligatorias (${activityProgress.requiredActivitiesCompleted}/${activityProgress.requiredActivitiesTotal} completadas)`,
    },
  )
}

async function upsertLessonProgress(
  supabase: SupabaseServerClient,
  userId: string,
  lessonId: string,
  enrollmentId: string,
  organizationId: string | null,
  now: string,
) {
  const { data: existingProgress } = await supabase
    .from('user_lesson_progress')
    .select('progress_id, is_completed, video_progress_percentage')
    .eq('enrollment_id', enrollmentId)
    .eq('lesson_id', lessonId)
    .single()

  if (existingProgress) {
    const { error } = await supabase
      .from('user_lesson_progress')
      .update({
        is_completed: true,
        lesson_status: 'completed',
        completed_at: now,
        video_progress_percentage: 100,
        last_accessed_at: now,
        updated_at: now,
      })
      .eq('progress_id', existingProgress.progress_id)

    if (error) {
      throw new LessonProgressError(
        'LESSON_PROGRESS_UPDATE_FAILED',
        500,
        'Error al actualizar progreso',
      )
    }
  } else {
    const { error } = await supabase.from('user_lesson_progress').insert({
      user_id: userId,
      lesson_id: lessonId,
      enrollment_id: enrollmentId,
      organization_id: organizationId,
      is_completed: true,
      lesson_status: 'completed',
      video_progress_percentage: 100,
      completed_at: now,
      started_at: now,
      last_accessed_at: now,
    })

    if (error) {
      throw new LessonProgressError(
        'LESSON_PROGRESS_INSERT_FAILED',
        500,
        'Error al guardar progreso',
      )
    }
  }
}

async function recalculateOverallProgress(
  supabase: SupabaseServerClient,
  enrollmentId: string,
  lessons: LessonRow[],
  now: string,
) {
  const lessonIds = lessons.map((lesson) => lesson.lesson_id)
  const [materialQuizzesResult, activityQuizzesResult, allProgressResult] =
    await Promise.all([
      supabase
        .from('lesson_materials')
        .select('lesson_id')
        .eq('hybrid_retired', false)
        .in('lesson_id', lessonIds)
        .eq('material_type', 'quiz'),
      supabase
        .from('lesson_activities')
        .select('lesson_id')
        .eq('hybrid_retired', false)
        .in('lesson_id', lessonIds)
        .eq('activity_type', 'quiz')
        .eq('is_required', true),
      supabase
        .from('user_lesson_progress')
        .select('lesson_id, video_progress_percentage, quiz_passed')
        .eq('enrollment_id', enrollmentId),
    ])

  const lessonsWithQuizzes = new Set<string>()
  ;(materialQuizzesResult.data || []).forEach((quiz) =>
    lessonsWithQuizzes.add(quiz.lesson_id),
  )
  ;(activityQuizzesResult.data || []).forEach((quiz) =>
    lessonsWithQuizzes.add(quiz.lesson_id),
  )

  const progressMap = new Map(
    ((allProgressResult.data || []) as ProgressSummaryRow[]).map((progress) => [
      progress.lesson_id,
      progress,
    ]),
  )

  const overallProgress = calculateCourseProgress(
    lessons.map((lesson) => {
      const progress = progressMap.get(lesson.lesson_id)
      return {
        lesson_id: lesson.lesson_id,
        video_progress_percentage: progress?.video_progress_percentage || 0,
        quiz_passed: progress?.quiz_passed || false,
      }
    }),
    lessonsWithQuizzes,
  )

  const { data: previousEnrollment } = await supabase
    .from('user_course_enrollments')
    .select('overall_progress_percentage, enrollment_status')
    .eq('enrollment_id', enrollmentId)
    .single()

  await supabase
    .from('user_course_enrollments')
    .update({
      overall_progress_percentage: overallProgress,
      last_accessed_at: now,
      updated_at: now,
      enrollment_status: overallProgress === 100 ? 'completed' : 'active',
      completed_at: overallProgress === 100 ? now : null,
    })
    .eq('enrollment_id', enrollmentId)

  return {
    overallProgress,
    wasCompleted: previousEnrollment?.enrollment_status === 'completed',
  }
}

export async function completeLessonProgress(
  supabase: SupabaseServerClient,
  userId: string,
  slug: string,
  lessonId: string,
  organizationId?: string | null,
) {
  const { course, lessons } = await loadCourseAndLessons(supabase, slug)
  const lessonIndex = lessons.findIndex((lesson) => lesson.lesson_id === lessonId)

  if (lessonIndex === -1) {
    throw new LessonProgressError(
      'LESSON_NOT_FOUND',
      404,
      'Leccion no encontrada',
    )
  }

  const enrollment = await ensureEnrollment(
    supabase,
    userId,
    course.id,
    organizationId,
  )
  await validatePreviousLessonCompletion(
    supabase,
    enrollment.enrollment_id,
    lessons,
    lessonIndex,
  )
  await validateRequiredQuizzes(supabase, userId, lessonId, enrollment.enrollment_id)
  await validateRequiredActivities(
    supabase,
    userId,
    course.id,
    course.title,
    course.instructor_id,
    lessonId,
    enrollment.enrollment_id,
    enrollment.organization_id,
  )

  const now = new Date().toISOString()
  await upsertLessonProgress(
    supabase,
    userId,
    lessonId,
    enrollment.enrollment_id,
    enrollment.organization_id,
    now,
  )

  const { overallProgress, wasCompleted } = await recalculateOverallProgress(
    supabase,
    enrollment.enrollment_id,
    lessons,
    now,
  )

  const notebookGeneration = await runLessonProgressSideEffects(
    {
      supabase,
      userId,
      courseId: course.id,
      enrollmentId: enrollment.enrollment_id,
      courseTitle: course.title,
      lessonId,
      lessonTitle: lessons[lessonIndex]?.lesson_title,
      instructorId: course.instructor_id,
      organizationId: enrollment.organization_id || organizationId || null,
      wasCompleted,
      now,
    },
    overallProgress,
  )

  return {
    lessonId,
    notebookGeneration,
    overallProgress,
  }
}
