'use client'

import type { CSSProperties } from 'react'
import { useBusinessPanelTheme } from '../../hooks/useBusinessPanelTheme'
import styles from './BusinessPendingCoursesPage/Reviews.module.css'
import { useEffect } from 'react'
import { useTour } from '@/features/tours'
import { businessPanelReviewsTour } from '@/features/tours/config/business-panel-reviews.tour'
import { ReviewConfirmationModals } from './BusinessPendingCoursesPage/ReviewConfirmationModals'
import { ReviewEmptyState } from './BusinessPendingCoursesPage/ReviewEmptyState'
import { ReviewErrorState } from './BusinessPendingCoursesPage/ReviewErrorState'
import { ReviewFiltersPanel } from './BusinessPendingCoursesPage/ReviewFiltersPanel'
import { ReviewHeader } from './BusinessPendingCoursesPage/ReviewHeader'
import { ReviewLoadingState } from './BusinessPendingCoursesPage/ReviewLoadingState'
import { ReviewStatsGrid } from './BusinessPendingCoursesPage/ReviewStatsGrid'
import { CourseReviewGrid } from './BusinessPendingCoursesPage/CourseReviewGrid'
import { useBusinessPendingCoursesPage } from './BusinessPendingCoursesPage/useBusinessPendingCoursesPage'
import type { BusinessPendingCoursesPageProps } from './BusinessPendingCoursesPage/types'

export function BusinessPendingCoursesPage({ basePath }: BusinessPendingCoursesPageProps) {
  const theme = useBusinessPanelTheme()
  const page = useBusinessPendingCoursesPage()
  const { autoStartIfNeeded } = useTour(businessPanelReviewsTour)

  useEffect(() => {
    if (!page.isLoading) {
      return autoStartIfNeeded()
    }
  }, [autoStartIfNeeded, page.isLoading])

  if (page.isLoading) {
    return <ReviewLoadingState />
  }

  if (page.error) {
    return <ReviewErrorState error={page.error} title={page.tReviews('errors.loadTitle')} />
  }

  return (
    <>
      <div
        className={styles.page}
        style={
          {
            '--dashboard-primary': theme.primaryColor,
            '--dashboard-accent': theme.accentColor,
            '--review-text': theme.textColor,
            '--review-muted': theme.subtextColor,
            '--review-border': theme.borderColor,
            '--review-surface': theme.cardBg,
            '--review-input': theme.inputBg,
          } as CSSProperties
        }
      >
        <ReviewHeader title={page.tReviews('title')} subtitle={page.tReviews('subtitle')} />
        <ReviewStatsGrid counts={page.counts} tReviews={page.tReviews} />
        <ReviewFiltersPanel
          activeTab={page.activeTab}
          counts={page.counts}
          searchTerm={page.searchTerm}
          tReviews={page.tReviews}
          onSearchChange={page.setSearchTerm}
          onTabChange={page.setActiveTab}
        />
        {page.filteredCourses.length === 0 ? (
          <ReviewEmptyState activeTab={page.activeTab} tReviews={page.tReviews} />
        ) : (
          <CourseReviewGrid
            activeTab={page.activeTab}
            basePath={basePath}
            courses={page.filteredCourses}
            language={page.i18n.language}
            tReviews={page.tReviews}
            onApprove={page.setCourseToApprove}
            onDelete={page.setCourseToDelete}
            onReject={page.setCourseToReject}
          />
        )}
        <ReviewConfirmationModals
          activeTab={page.activeTab}
          courseToApprove={page.courseToApprove}
          courseToDelete={page.courseToDelete}
          courseToReject={page.courseToReject}
          tReviews={page.tReviews}
          onApprove={page.handleApprove}
          onDelete={page.handleDelete}
          onReject={page.handleReject}
          onApproveClose={() => page.setCourseToApprove(null)}
          onDeleteClose={() => page.setCourseToDelete(null)}
          onRejectClose={() => page.setCourseToReject(null)}
        />
      </div>
    </>
  )
}
