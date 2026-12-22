import { useId } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import s from './Evolution.module.css'

// Each component uses the same four Bézier segments so the strands can
// move continuously between gathering, branching, rising and weaving.
function strand(component: number, i: number) {
  const t = i / 20
  const a = 44 * (t - 0.5)
  const b = Math.sin(t * Math.PI) * 30
  switch (component) {
    case 0:
      return `M0 ${50 + a} C70 ${50 + a * 2.4} 85 ${50 - a * 2} 152 50 S245 ${50 + a * 2.5} 306 ${50 + a} S380 ${50 - a * 0.5} 418 50 S505 ${50 + b * 0.6} 560 50`
    case 1:
      return `M0 50 C70 50 80 ${50 + a} 152 ${50 + a} S245 ${50 - a * 1.6} 306 ${50 - a * 1.6} S370 ${50 + a * 0.5} 418 ${50 + a * 0.5} S500 ${50 + a} 560 ${50 + a}`
    case 2:
      return `M0 ${81 + a * 0.6} C65 ${81 + a} 90 ${62 - b} 152 ${65 - b} S246 ${70 + a} 306 ${55 + a} S373 ${12 + b} 418 ${28 + b} S480 ${15 - a} 560 ${12 + a * 0.6}`
    default:
      return `M0 50 C65 ${50 - a * 2.7} 105 ${50 + a * 2.5} 152 50 S240 ${50 - a * 3} 306 50 S375 ${50 + a * 3} 418 50 S520 ${50 - a * 2.3} 560 50`
  }
}

const shapes = [0, 1, 2, 3].map((index) =>
  Array.from({ length: 21 }, (_, i) => strand(index, i)),
)

// Offset each crest independently, keeping both ends of the ribbon anchored.
function wave(i: number, phase: number) {
  const a = (i - 10) * 2.2
  const shift = Math.sin(phase) * 35
  const lift = Math.cos(phase) * 13
  const left = 50 + a + lift
  const mid = 50 - a * 1.5 - lift
  const right = 50 + a * 0.6 + lift
  // SVG markup must match across the server and browser math implementations.
  return [
    'M0 50 C70 50 80',
    left,
    152 + shift,
    left,
    'S245',
    mid,
    306 + shift,
    mid,
    'S370',
    right,
    418 + shift * 0.7,
    right,
    'S500 50 560 50',
  ]
    .map((v) => (typeof v === 'number' ? v.toFixed(2) : v))
    .join(' ')
}
const waves = shapes[1].map((_, i) =>
  Array.from({ length: 9 }, (_, step) =>
    wave(i, (step * Math.PI) / 4 + i * 0.045),
  ).join(';'),
)

export function EcosystemFlow({
  selected,
  undulate = false,
}: {
  selected: number
  undulate?: boolean
}) {
  const id = useId()
  const reduced = useReducedMotion()
  return (
    <svg
      data-undulate={undulate || undefined}
      className={s.flow}
      viewBox="0 0 560 100"
      fill="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
          <stop stopColor="var(--teal)" stopOpacity="0" />
          <stop offset=".22" stopColor="var(--teal)" />
          <stop offset=".56" stopColor="var(--ink)" />
          <stop offset=".8" stopColor="var(--teal)" />
          <stop offset="1" stopColor="var(--teal)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g stroke={'url(#' + id + ')'}>
        {shapes[selected].map((d, i) =>
          undulate ? (
            <path
              key={i}
              d={wave(i, i * 0.045)}
              strokeOpacity={0.22 + Math.abs(i - 10) * 0.045}
              strokeWidth={0.85}
            >
              {!reduced && (
                <animate
                  attributeName="d"
                  values={waves[i]}
                  dur="9s"
                  repeatCount="indefinite"
                />
              )}
            </path>
          ) : (
            <motion.path
              key={i}
              initial={false}
              animate={{ d }}
              strokeOpacity={0.22 + Math.abs(i - 10) * 0.045}
              strokeWidth={0.85}
              transition={
                reduced
                  ? { duration: 0 }
                  : {
                      duration: 0.68,
                      delay: i * 0.009,
                      ease: [0.22, 0.75, 0.21, 1],
                    }
              }
            />
          ),
        )}
      </g>
      {!undulate && (
        <path
          key={selected}
          className={s.spark}
          pathLength="1"
          stroke="var(--teal)"
          strokeWidth="2"
          strokeLinecap="round"
          d={shapes[selected][6]}
        />
      )}
    </svg>
  )
}
