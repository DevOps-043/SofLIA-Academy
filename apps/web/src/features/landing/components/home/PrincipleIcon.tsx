import { useId } from 'react'
import s from './Evolution.module.css'

export type Principle = 'memory' | 'governance' | 'evidence'

// The three symbols share one projection and one light source.
export function PrincipleIcon({ kind }: { kind: Principle }) {
  const id = useId()
  const top = 'url(#' + id + '-top)'
  const left = 'url(#' + id + '-left)'
  const right = 'url(#' + id + '-right)'
  const edge = 'url(#' + id + '-edge)'
  return (
    <svg className={s.symbol} viewBox="0 0 80 80" fill="none" aria-hidden>
      <defs>
        <linearGradient id={id + '-top'} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--crystal-ice)" />
          <stop offset=".45" stopColor="var(--crystal-mint)" />
          <stop offset="1" stopColor="var(--crystal-lagoon)" />
        </linearGradient>
        <linearGradient id={id + '-left'} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--crystal-aqua)" />
          <stop offset="1" stopColor="var(--crystal-petrol)" />
        </linearGradient>
        <linearGradient id={id + '-right'} x1="0" y1="0" x2="1" y2=".6">
          <stop stopColor="var(--crystal-navy)" />
          <stop offset="1" stopColor="var(--crystal-sea)" />
        </linearGradient>
        <linearGradient id={id + '-edge'} x1="0" y1="0" x2=".3" y2="1">
          <stop stopColor="var(--crystal-edge)" />
          <stop offset="1" stopColor="var(--crystal-rim)" stopOpacity=".25" />
        </linearGradient>
      </defs>
      <g stroke={edge} strokeWidth=".8" strokeLinejoin="round">
        {kind === 'memory' &&
          [2, 1, 0].map((i) => (
            <g
              key={i}
              transform={'translate(0 ' + i * 12 + ')'}
              opacity={1 - i * 0.15}
            >
              <path fill={left} d="M8 23 40 40V47L8 30Z" />
              <path fill={right} d="M40 40 72 23V30L40 47Z" />
              <path fill={top} d="M8 23 40 6 72 23 40 40Z" />
              <path
                stroke="var(--crystal-edge)"
                strokeOpacity=".7"
                d="m24 23 16-8 16 8-16 8Z"
              />
            </g>
          ))}
        {kind === 'governance' && (
          <>
            <path fill={left} d="M10 21 40 37V74L10 57Z" />
            <path fill={right} d="M40 37 70 21V57L40 74Z" />
            <path
              fill={top}
              fillRule="evenodd"
              d="M10 21 40 5 70 21 40 37ZM25 21 40 29 55 21 40 13Z"
            />
            <path fill={right} d="M25 21 40 13V29Z" />
            <path fill={left} d="M40 13 55 21 40 29Z" />
            <path
              stroke="var(--crystal-highlight)"
              strokeWidth="2"
              strokeLinecap="round"
              d="m48 50 5 3 10-16"
            />
            <path
              stroke="var(--crystal-stripe)"
              opacity=".38"
              d="m17 33 16 9m-16-1 16 9m-16-1 16 9"
            />
          </>
        )}
        {kind === 'evidence' &&
          [2, 1, 0].map((i) => {
            const h = 17 + i * 11
            return (
              <g
                key={i}
                transform={
                  'translate(' + (7 + i * 20) + ' ' + (63 - i * 10) + ')'
                }
              >
                <path fill={left} d={'M0 0l13 7v-' + h + 'l-13-7Z'} />
                <path fill={right} d={'M13 7l13-7v-' + h + 'l-13 7Z'} />
                <path fill={top} d={'M0 -' + h + 'l13-7 13 7-13 7Z'} />
              </g>
            )
          })}
      </g>
    </svg>
  )
}
