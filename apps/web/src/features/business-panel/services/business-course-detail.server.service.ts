import 'server-only'

import { createAdminClient } from '../../../lib/supabase/admin'
import { getCourseEnrollmentCounts } from '@/features/courses/services/course-enrollment-counts.server.service'
import type { BusinessCourseDetail } from '../types/business-course-detail.types'
import {
  buildBusinessCourseModules,
  mapBusinessCourseReviews,
  resolveBusinessCourseInstructorId,
} from './business-course-detail.server.helpers'
import type { BusinessCourseDetailOptions } from './business-course-detail.server.types'
import {
  fetchCourseModulesAndReviews,
  fetchCourseRow,
  fetchLessonsForModules,
} from './business-course-content-query.server.service'
import { resolveGeneratedCourseInstructor } from './business-course-generated-instructor.server.service'
import {
  fetchInstructorById,
  mapInstructor,
} from './business-course-instructor-query.server.service'
import { fetchCourseSupplements } from './business-course-supplements-query.server.service'
import { buildCourseStats } from './business-course-stats.mapper'
import { fetchSubscriptionStatus } from './business-course-subscription-status.server.service'
import { isActivatedOwnHybridCourse } from './business-course-scope'

export class BusinessCourseDetailServerService {
  static async getCourseDetail({
    courseId,
    businessUserId,
    organizationId,
  }: BusinessCourseDetailOptions): Promise<BusinessCourseDetail | null> {
    // Called by the business route after requireBusiness authorizes the org.
    // Catalog preview must not depend on the manager's personal enrollment.
    const catalogClient = createAdminClient()
    const purchaseClient = catalogClient
    const { data: course, error: courseError } = await fetchCourseRow(
      catalogClient,
      courseId,
      organizationId,
    )

    if (courseError) throw courseError
    if (!course) return null

    const [modulesAndReviews, subscriptionStatus, enrollmentCounts] = await Promise.all([
      fetchCourseModulesAndReviews(catalogClient, course.id),
      fetchSubscriptionStatus(
        purchaseClient,
        businessUserId,
        organizationId,
        course.id,
        isActivatedOwnHybridCourse(course, organizationId),
      ),
      getCourseEnrollmentCounts(catalogClient, [course.id], organizationId),
    ])
    const [modules, reviews] = modulesAndReviews
    const moduleIds = modules.map((module) => module.module_id)
    const lessons = await fetchLessonsForModules(catalogClient, moduleIds)
    const { materials, activities } = await fetchCourseSupplements(
      catalogClient,
      lessons,
    )
    const modulesWithLessons = buildBusinessCourseModules(
      modules,
      lessons,
      materials,
      activities,
    )
    const instructorId = resolveBusinessCourseInstructorId(
      course.instructor_id,
      modulesWithLessons,
    )
    let instructorRow = instructorId
      ? await fetchInstructorById(catalogClient, instructorId)
      : null

    if (!instructorRow) {
      instructorRow = await resolveGeneratedCourseInstructor(
        catalogClient,
        course,
      )
    }

    return {
      id: course.id,
      title: course.title,
      description: course.description,
      category: course.category,
      level: course.level,
      instructor: mapInstructor(instructorRow),
      duration: course.duration_total_minutes,
      thumbnail_url: course.thumbnail_url,
      slug: course.slug,
      price: course.price,
      rating: course.average_rating || 0,
      student_count: enrollmentCounts.get(course.id) ?? 0,
      review_count: course.review_count || 0,
      learning_objectives: course.learning_objectives || [],
      created_at: course.created_at,
      updated_at: course.updated_at,
      stats: buildCourseStats(modulesWithLessons),
      modules: modulesWithLessons,
      reviews: mapBusinessCourseReviews(reviews),
      subscription_status: subscriptionStatus,
    }
  }
}
