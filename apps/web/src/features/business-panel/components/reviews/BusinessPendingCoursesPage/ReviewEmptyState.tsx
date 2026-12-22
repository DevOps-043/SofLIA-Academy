import styles from './Reviews.module.css'
import glass from '@/core/components/panel/AcademyGlass.module.css'
import { trackGlass } from '@/core/components/panel/AcademyWave'
import { ClipboardCheck } from 'lucide-react'
import { useBusinessPanelTheme } from '../../../hooks/useBusinessPanelTheme'
import type { ReviewTab, ReviewTranslator } from './types'

interface ReviewEmptyStateProps {
  activeTab: ReviewTab
  tReviews: ReviewTranslator
}

export function ReviewEmptyState({ activeTab, tReviews }: ReviewEmptyStateProps) {
  const panelTheme = useBusinessPanelTheme()
  const titleKey = activeTab === 'pending' ? 'empty.pendingTitle' : 'empty.rejectedTitle'

  return (
    <div className={`${styles.empty} ${glass.glint}`} onPointerMove={trackGlass}>
      <div
        className="w-16 h-16 rounded-2xl border flex items-center justify-center mx-auto mb-4"
        style={{ backgroundColor: panelTheme.hoverBg, borderColor: panelTheme.borderColor }}
      >
        <ClipboardCheck className="w-8 h-8" style={{ color: panelTheme.mutedTextColor }} />
      </div>
      <p className="text-lg font-semibold mb-2" style={{ color: panelTheme.textColor }}>
        {tReviews(titleKey)}
      </p>
      <p style={{ color: panelTheme.subtextColor }}>{tReviews('empty.description')}</p>
    </div>
  )
}
