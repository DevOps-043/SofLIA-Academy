import { motion } from 'framer-motion'
import glass from '@/core/components/panel/AcademyGlass.module.css'
import { trackGlass } from '@/core/components/panel/AcademyWave'
import { useMotionSafe } from '@/lib/utils/motion'
import styles from './Reviews.module.css'

import { CourseReviewDetails } from './CourseReviewDetails'
import { CourseReviewImage } from './CourseReviewImage'
import type { ReviewCourseCardProps } from './types'

export function CourseReviewCard({
  activeTab,
  basePath,
  course,
  index,
  labels,
  language,
  onApprove,
  onDelete,
  onReject,
}: ReviewCourseCardProps) {
  const { disableHeavy, interfaceTransition, interfaceStaggerSeconds } = useMotionSafe()

  return (
    <motion.article
      initial={disableHeavy ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        ...interfaceTransition,
        delay: disableHeavy ? 0 : Math.min(index * interfaceStaggerSeconds, 0.12),
      }}
      className={`${styles.card} ${glass.glint}`}
      onPointerMove={trackGlass}
    >
      <CourseReviewImage course={course} labels={labels} />
      <CourseReviewDetails
        activeTab={activeTab}
        basePath={basePath}
        course={course}
        labels={labels}
        language={language}
        onApprove={onApprove}
        onDelete={onDelete}
        onReject={onReject}
      />
    </motion.article>
  )
}
