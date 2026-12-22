import styles from './Reviews.module.css'
import { BookOpen } from 'lucide-react'
import { AcademyWave } from '@/core/components/panel/AcademyWave'

interface CourseThumbnailProps {
  thumbnailUrl?: string
  title: string
}

export function CourseThumbnail({ thumbnailUrl, title }: CourseThumbnailProps) {
  if (thumbnailUrl) {
    return <img src={thumbnailUrl} alt={title} className="w-full h-full object-cover" />
  }

  return (
    <div className={styles.placeholder}>
      <AcademyWave still />
      <BookOpen aria-hidden="true" />
    </div>
  )
}
