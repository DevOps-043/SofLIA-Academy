'use client'

import type { ReactNode } from 'react'
import { useMotionSafe } from '@/lib/utils/motion'
import { AcademyWave, trackGlass } from './AcademyWave'
import glass from './AcademyGlass.module.css'

export function AcademyPageHero({
  as: Tag = 'section',
  className,
  children,
}: {
  as?: 'section' | 'header'
  className: string
  children: ReactNode
}) {
  const { disableHeavy } = useMotionSafe()
  return (
    <Tag
      className={`${className} ${glass.hero} ${glass.glint} ${glass.pageHero}`}
      onPointerMove={trackGlass}
    >
      <AcademyWave still={disableHeavy} />
      {children}
    </Tag>
  )
}
