import { BookPlus, ClipboardClock, FileClock, FileX2 } from 'lucide-react'
import type { CSSProperties } from 'react'
import styles from './Reviews.module.css'
import glass from '@/core/components/panel/AcademyGlass.module.css'
import { trackGlass } from '@/core/components/panel/AcademyWave'

import { useBusinessPanelTheme } from '../../../hooks/useBusinessPanelTheme'
import type { ReviewCounts, ReviewTranslator } from './types'

interface ReviewStatsGridProps {
  counts: ReviewCounts
  tReviews: ReviewTranslator
}

export function ReviewStatsGrid({ counts, tReviews }: ReviewStatsGridProps) {
  const panelTheme = useBusinessPanelTheme()

  const stats = [
    { key: 'pending', Icon: ClipboardClock, color: panelTheme.actionColor },
    { key: 'rejected', Icon: FileX2, color: panelTheme.dangerColor },
    { key: 'updates', Icon: FileClock, color: panelTheme.brandColor },
    { key: 'fresh', Icon: BookPlus, color: panelTheme.successColor },
  ] as const

  return (
    <dl id="tour-reviews-stats" className={`${styles.stats} ${glass.glint}`} onPointerMove={trackGlass}>
      {stats.map(({ key, Icon, color }) => (
        <div key={key} style={{ '--tone': color } as CSSProperties}>
          <dt>
            <Icon aria-hidden="true" />
            {tReviews(`stats.${key}`)}
          </dt>
          <dd>{counts[key]}</dd>
        </div>
      ))}
    </dl>
  )
}
