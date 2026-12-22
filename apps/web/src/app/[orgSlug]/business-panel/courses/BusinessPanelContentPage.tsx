'use client'

import glass from '@/core/components/panel/AcademyGlass.module.css'
import { AcademyWave, trackGlass } from '@/core/components/panel/AcademyWave'
import { useTranslation } from 'react-i18next'
import { useMotionSafe } from '@/lib/utils/motion'
import type { CSSProperties } from 'react'
import { useState } from 'react'
import { BookOpen, Route, type LucideIcon } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useBusinessPanelTheme } from '@/features/business-panel/hooks/useBusinessPanelTheme'
import { useTourStore } from '@/features/tours/tour.store'
import { CoursesPageContent } from './CoursesPageContent'
import { BusinessLearningPathsPage } from '@/features/business-panel/components/BusinessLearningPathsPage'
import styles from './ContentPanel.module.css'

type ContentTab = 'courses' | 'paths'

interface TabDef {
  id: ContentTab
  label: string
  icon: LucideIcon
}

interface BusinessPanelContentPageProps {
  initialTab: ContentTab
}

type ContentPanelVariables = CSSProperties & Record<`--content-${string}`, string>

export function BusinessPanelContentPage({ initialTab }: BusinessPanelContentPageProps) {
  const [activeTab, setActiveTab] = useState<ContentTab>(initialTab)
  const { t } = useTranslation('business')
  const { disableHeavy } = useMotionSafe()
  const isPath = activeTab === 'paths'
  const titleId = isPath ? 'learning-paths-page-title' : 'courses-page-title'
  const theme = useBusinessPanelTheme()
  const stopTour = useTourStore((state) => state.stopTour)
  const router = useRouter()
  const pathname = usePathname()

  const tabs: TabDef[] = [
    { id: 'courses', label: 'Cursos', icon: BookOpen },
    { id: 'paths', label: 'Rutas de aprendizaje', icon: Route },
  ]

  function handleTabChange(tab: ContentTab) {
    // Stop any running tour before switching so Joyride doesn't fire TARGET_NOT_FOUND
    // events for the outgoing tab's elements, leaving a stale overlay or incorrectly
    // marking the tour as completed in the persisted store.
    stopTour()
    setActiveTab(tab)
    // Reflect the active tab in the URL so BusinessPanelHeader's useSearchParams()
    // picks up the correct tour restart action for the visible tab.
    const params = tab === 'paths' ? '?tab=paths' : ''
    router.replace(`${pathname}${params}`, { scroll: false })
  }

  const contentPanelVariables: ContentPanelVariables = {
    '--content-accent': theme.accentColor,
    '--content-action': theme.actionColor,
    '--content-border': theme.borderColor,
    '--content-card': theme.cardBg,
    '--content-danger': theme.dangerColor,
    '--content-divider': theme.dividerColor,
    '--content-input': theme.inputBg,
    '--content-muted': theme.mutedTextColor,
    '--content-on-action': theme.onActionColor,
    '--content-primary': theme.primaryColor,
    '--content-secondary': theme.secondaryColor,
    '--content-subtext': theme.subtextColor,
    '--content-success': theme.successColor,
    '--content-text': theme.textColor,
    '--content-warning': theme.warningColor,
  }

  return (
    <div className={styles.page} style={contentPanelVariables}>
      <div className={styles.pageStack}>
        <section
          id={isPath ? 'tour-paths-hero' : undefined}
          data-tour-id={isPath ? undefined : 'business-panel-courses--hero'}
          className={`${styles.hero} ${glass.hero} ${glass.glint}`}
          aria-labelledby={titleId}
          onPointerMove={trackGlass}
        >
          <AcademyWave still={disableHeavy} />
          <div className={styles.heroCopy} key={activeTab}>
            <p className={styles.eyebrow}>{t(isPath ? 'learningPathsPage.badge' : 'courses.badge')}</p>
            <h1 className={styles.heroTitle} id={titleId}>
              {t(isPath ? 'learningPathsPage.title' : 'courses.title')}
            </h1>
            <p className={styles.heroDescription}>
              {t(isPath ? 'learningPathsPage.subtitle' : 'courses.subtitle')}
            </p>
          </div>
          <div className={styles.sectionTabs} role="tablist" aria-label="Tipo de contenido">
            {tabs.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`content-panel-${id}`}
                  onClick={() => handleTabChange(id)}
                  className={`${styles.sectionTab} ${isActive ? styles.sectionTabActive : ''}`}
                >
                  <span className={styles.sectionTabIcon} aria-hidden="true">
                    <Icon />
                  </span>
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        </section>

        <div
          id={`content-panel-${activeTab}`}
          role="tabpanel"
          className={styles.contentBody}
        >
          {/* Unmount inactive tab so its tour can auto-start cleanly on each activation. */}
          {activeTab === 'courses' && <CoursesPageContent />}
          {activeTab === 'paths' && <BusinessLearningPathsPage />}
        </div>
      </div>
    </div>
  )
}
