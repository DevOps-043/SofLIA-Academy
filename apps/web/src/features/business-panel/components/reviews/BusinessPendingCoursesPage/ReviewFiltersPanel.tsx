import { BusinessPanelSearchInput } from '../../shared/BusinessPanelSearchInput'
import styles from './Reviews.module.css'
import glass from '@/core/components/panel/AcademyGlass.module.css'
import { trackGlass } from '@/core/components/panel/AcademyWave'

import { ReviewTabs } from './ReviewTabs'
import type { ReviewCounts, ReviewTab, ReviewTranslator } from './types'

interface ReviewFiltersPanelProps {
  activeTab: ReviewTab
  counts: ReviewCounts
  searchTerm: string
  tReviews: ReviewTranslator
  onSearchChange: (value: string) => void
  onTabChange: (tab: ReviewTab) => void
}

export function ReviewFiltersPanel({
  activeTab,
  counts,
  searchTerm,
  tReviews,
  onSearchChange,
  onTabChange,
}: ReviewFiltersPanelProps) {
  return (
    <div id="tour-reviews-filters" className={`${styles.filters} ${glass.glint}`} onPointerMove={trackGlass}>
      <ReviewTabs activeTab={activeTab} counts={counts} tReviews={tReviews} onTabChange={onTabChange} />
      <div className={styles.search}>
        <BusinessPanelSearchInput
          value={searchTerm}
          onChange={onSearchChange}
          placeholder={tReviews('searchPlaceholder')}
        />
      </div>
    </div>
  )
}
