'use client'

import glass from '@/core/components/panel/AcademyGlass.module.css'
import { trackGlass } from '@/core/components/panel/AcademyWave'
import type { LearnPageLogicResult } from '@/features/courses/hooks/useLearnPageLogic'
import { EmptyCourseContent } from './EmptyCourseContent'
import { LessonLoadingState } from './LessonLoadingState'
import { LessonTabContent } from './LessonTabContent'
import { LessonTabsBar } from './LessonTabsBar'
import type { CourseLearnShellState } from './useCourseLearnShellState'
import styles from './CourseLessonPanel.module.css'

export function CourseLessonPanel({ logic, shell }: { logic: LearnPageLogicResult; shell: CourseLearnShellState }) {
  return (
    <div
      data-tour-id="course-learn--lesson-panel"
      onPointerMove={shell.disableHeavyEffects ? undefined : trackGlass}
      className={`${styles.lessonPanel} ${
        shell.disableHeavyEffects ? styles.lessonPanelLite : glass.glint
      }`}
    >
      {logic.modules.length === 0 ? <EmptyCourseContent /> : logic.currentLesson ? <><LessonTabsBar logic={logic} /><LessonTabContent logic={logic} shell={shell} /></> : <LessonLoadingState logic={logic} />}
    </div>
  )
}
