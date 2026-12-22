import styles from './Reviews.module.css'
import glass from '@/core/components/panel/AcademyGlass.module.css'
import { AcademyWave, trackGlass } from '@/core/components/panel/AcademyWave'
import { useMotionSafe } from '@/lib/utils/motion'
import { useTranslation } from 'react-i18next'

interface ReviewHeaderProps {
  title: string
  subtitle: string
}

export function ReviewHeader({ title, subtitle }: ReviewHeaderProps) {
  const { disableHeavy } = useMotionSafe()
  const { t } = useTranslation('business')

  return (
    <header
      id="tour-reviews-header"
      onPointerMove={trackGlass}
      className={`${styles.hero} ${glass.hero} ${glass.glint}`}
    >
      <AcademyWave still={disableHeavy} />
      <div>
        <span>{t('dashboard.title')}</span>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
    </header>
  )
}
