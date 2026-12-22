
import glass from '@/core/components/panel/AcademyGlass.module.css'
import { AcademyWave, trackGlass } from '@/core/components/panel/AcademyWave'
import { useMotionSafe } from '@/lib/utils/motion'
import type { ReportsAnalyticsResponse } from '../../types/reports-analytics.types'
import { ReportsHeroActions } from './ReportsHeroActions'
import styles from './ReportsAnalytics.module.css'
import type { ReportsAnalyticsExporter, ReportsAnalyticsExportingState, ReportsAnalyticsLocale, ReportsAnalyticsT } from './types'

export function ReportsHero({
  data,
  isExporting,
  isGeneratingInsights,
  canGenerateInsights,
  hasInsights,
  locale,
  t,
  onExport,
  onGenerateInsights,
}: {
  data: ReportsAnalyticsResponse | null
  isExporting: ReportsAnalyticsExportingState
  isGeneratingInsights: boolean
  canGenerateInsights: boolean
  hasInsights: boolean
  locale: ReportsAnalyticsLocale
  t: ReportsAnalyticsT
  onExport: ReportsAnalyticsExporter
  onGenerateInsights: (locale: ReportsAnalyticsLocale) => void
}) {
  const { disableHeavy } = useMotionSafe()
  return (
    <section
      id="tour-reports-hero"
      className={`${styles.hero} ${glass.hero} ${glass.glint}`}
      onPointerMove={trackGlass}
      aria-labelledby="reports-page-title"
    >
      <AcademyWave still={disableHeavy} />

      <div className={styles.heroCopy}>
        <p className={styles.eyebrow}>{t('reportsAnalytics.eyebrow')}</p>
        <h1 id="reports-page-title" className={styles.heroTitle}>
          {t('reportsAnalytics.title')}
        </h1>
        <p className={styles.heroDescription}>
          {t('reportsAnalytics.description')}
        </p>
      </div>

      <ReportsHeroActions
        canUseData={Boolean(data)}
        isExporting={isExporting}
        isGeneratingInsights={isGeneratingInsights}
        canGenerateInsights={canGenerateInsights}
        hasInsights={hasInsights}
        locale={locale}
        t={t}
        onExport={onExport}
        onGenerateInsights={onGenerateInsights}
      />
    </section>
  )
}
