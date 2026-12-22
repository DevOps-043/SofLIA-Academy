'use client'

import { useId, type PointerEvent } from 'react'
import glass from './AcademyGlass.module.css'

// Highlight only the edge nearest the pointer without re-rendering the panel.
export function trackGlass(event: PointerEvent<HTMLElement>) {
  if (
    event.pointerType !== 'mouse' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return
  const el = event.currentTarget
  const { left, top, width, height } = el.getBoundingClientRect()
  const x = event.clientX - left,
    y = event.clientY - top
  const vertical = Math.min(x, width - x) < Math.min(y, height - y)
  el.style.setProperty(
    '--shine-x',
    (vertical ? (x < width / 2 ? 0 : width) : x) + 'px',
  )
  el.style.setProperty(
    '--shine-y',
    (vertical ? y : y < height / 2 ? 0 : height) + 'px',
  )
}

const curves = Array.from({ length: 32 }, (_, i) => {
  const k = i / 31
  return `M-20 ${180 + 60 * k} C130 ${220 - 220 * k} 232 ${-74 + 252 * k} 360 ${106 + 72 * k} S560 ${362 - 460 * k} 780 ${14 + 163 * k}`
})

export function AcademyWave({ still = false }: { still?: boolean }) {
  const gradient = useId()
  return (
    <svg
      className={glass.wave}
      data-still={still}
      viewBox="0 0 740 280"
      preserveAspectRatio="none"
      aria-hidden="true"
      fill="none"
    >
      <defs>
        <linearGradient id={gradient}>
          <stop stopColor="currentColor" stopOpacity="0" />
          <stop offset=".35" stopColor="currentColor" stopOpacity=".45" />
          <stop offset=".68" stopColor="white" stopOpacity=".83" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".54" />
        </linearGradient>
      </defs>
      <g stroke={'url(#' + gradient + ')'}>
        {curves.map((d, i) => (
          <path key={i} d={d} strokeWidth={i % 8 === 0 ? 1.5 : 0.85} />
        ))}
      </g>
      <path
        className={glass.spark}
        d={curves[21]}
        pathLength="1"
        stroke="white"
        strokeWidth="2"
      />
    </svg>
  )
}
