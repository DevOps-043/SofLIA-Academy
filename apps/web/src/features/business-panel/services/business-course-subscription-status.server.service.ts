import type { createAdminClient } from '../../../lib/supabase/admin'
import { logger } from '../../../lib/logger'
import type { BusinessCourseSubscriptionStatus } from '../types/business-course-detail.types'
import { SubscriptionService } from './subscription.service'
import { buildSubscriptionStatus } from './business-course-subscription-status.mapper'
import { isActivatedOwnHybridCourse } from './business-course-scope'
import { readSupabasePagesByIds } from '@/lib/api/pagination'

type PurchaseStatusClient = ReturnType<typeof createAdminClient>
type AssignmentCourse = Parameters<typeof isActivatedOwnHybridCourse>[0] & { id: string }

export async function checkBusinessAssignmentEntitlement(
  supabase: PurchaseStatusClient,
  userId: string,
  organizationId: string,
  courses: AssignmentCourse[],
): Promise<'course_unavailable' | 'subscription_required' | 'purchase_required' | 'allowed'> {
  if (courses.some(course => course.hybrid_organization_id && !isActivatedOwnHybridCourse(course, organizationId))) {
    return 'course_unavailable'
  }
  const commercialCourseIds = courses.filter(course => !isActivatedOwnHybridCourse(course, organizationId)).map(course => course.id)
  if (!commercialCourseIds.length) return 'allowed'

  if (!await SubscriptionService.hasActiveSubscription(userId, organizationId)) return 'subscription_required'
  const { data: purchases, error } = await readSupabasePagesByIds(commercialCourseIds, (ids, from, to) => supabase
    .from('organization_course_purchases')
    .select('course_id')
    .eq('organization_id', organizationId)
    .in('course_id', ids)
    .eq('access_status', 'active')
    .order('purchase_id')
    .range(from, to))
  if (error) throw error
  const purchasedIds = new Set(purchases.map(purchase => purchase.course_id))
  return commercialCourseIds.every(id => purchasedIds.has(id)) ? 'allowed' : 'purchase_required'
}

export async function fetchSubscriptionStatus(
  supabase: PurchaseStatusClient,
  businessUserId: string,
  organizationId: string | undefined,
  courseId: string,
  isOwnHybridCourse = false,
): Promise<BusinessCourseSubscriptionStatus> {
  const emptyStatus = buildSubscriptionStatus(false, false, false, false, 0, 10)
  if (!organizationId) return emptyStatus
  if (isOwnHybridCourse) {
    return { ...buildSubscriptionStatus(false, false, true, false, 0, 10), is_own_hybrid_course: true }
  }

  const hasSubscription = await hasActiveBusinessSubscription(
    businessUserId,
    organizationId,
  )
  const purchaseStatus = await getOrganizationCoursePurchaseStatus(
    supabase,
    organizationId,
    courseId,
    hasSubscription,
  )

  return buildSubscriptionStatus(
    hasSubscription,
    purchaseStatus.isOrganizationPurchased,
    hasSubscription && purchaseStatus.isOrganizationPurchased,
    purchaseStatus.canPurchaseForFree,
    purchaseStatus.monthlyCourseCount,
    purchaseStatus.maxCoursesPerPeriod,
  )
}

async function hasActiveBusinessSubscription(
  businessUserId: string,
  organizationId: string,
) {
  try {
    return await SubscriptionService.hasActiveSubscription(businessUserId, organizationId)
  } catch (error) {
    logger.warn('Error checking subscription for business course detail', {
      error,
      businessUserId,
      organizationId,
    })
    return false
  }
}

async function getOrganizationCoursePurchaseStatus(
  supabase: PurchaseStatusClient,
  organizationId: string,
  courseId: string,
  hasSubscription: boolean,
) {
  let maxCoursesPerPeriod = 10
  let monthlyCourseCount = 0
  let canPurchaseForFree = false

  try {
    const { data: orgPurchase } = await supabase
      .from('organization_course_purchases')
      .select('purchase_id')
      .eq('organization_id', organizationId)
      .eq('course_id', courseId)
      .eq('access_status', 'active')
      .maybeSingle()

    const isOrganizationPurchased = Boolean(orgPurchase)
    if (!isOrganizationPurchased && hasSubscription) {
      const limitCheck = await SubscriptionService.canOrganizationPurchaseCourse(organizationId, 10)
      canPurchaseForFree = limitCheck.canPurchase
      monthlyCourseCount = limitCheck.currentCount
      maxCoursesPerPeriod = limitCheck.maxCourses
    }

    return { isOrganizationPurchased, canPurchaseForFree, monthlyCourseCount, maxCoursesPerPeriod }
  } catch (error) {
    logger.warn('Error checking organization purchase for business course detail', {
      error,
      organizationId,
      courseId,
    })
    return { isOrganizationPurchased: false, canPurchaseForFree, monthlyCourseCount, maxCoursesPerPeriod }
  }
}
