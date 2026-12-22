'use client'
import glass from '@/core/components/panel/AcademyGlass.module.css'
import type {CSSProperties} from 'react'


import {
  AdminDashboardActivitySection,
  AdminDashboardHero,
  AdminDashboardStatsSection,
  useAdminDashboardLogic,
} from './admin-dashboard'

export function AdminDashboard() {
  const {
    activities,
    activitiesLoading,
    error,
    greeting,
    isLoading,
    statsData,
    themeColors,
    todayLabel,
    userName,
  } = useAdminDashboardLogic()

  return (
    <div
      className={glass.admin}
      style={{'--dashboard-text': themeColors.textPrimary,'--dashboard-accent':themeColors.accent,'--dashboard-primary':themeColors.primary} as CSSProperties}
    >
      <AdminDashboardHero
        greeting={greeting}
        themeColors={themeColors}
        todayLabel={todayLabel}
        userName={userName}
      />

      <div className="space-y-8">
        <AdminDashboardStatsSection
          error={error}
          isLoading={isLoading}
          statsData={statsData}
          themeColors={themeColors}
        />

        <AdminDashboardActivitySection
          activities={activities}
          isLoading={activitiesLoading}
          themeColors={themeColors}
        />
      </div>
    </div>
  )
}
