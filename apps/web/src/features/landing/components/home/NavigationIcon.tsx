import { useId } from 'react'
import s from './NavigationIcon.module.css'

type SymbolName = 'language' | 'light' | 'dark' | 'download' | 'login' | 'menu'

/** The label belongs to the parent control. The artwork is decorative. */
export function NavigationIcon({ name }: { name: SymbolName }) {
  const id = useId()
  const glass = 'url(#' + id + ')'
  return (
    <svg
      aria-hidden="true"
      className={s.icon}
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2=".72" y2="1">
          <stop stopColor="currentColor" stopOpacity=".65" />
          <stop
            offset=".5"
            stopColor="var(--teal,currentColor)"
            stopOpacity=".36"
          />
          <stop offset="1" stopColor="currentColor" stopOpacity=".07" />
        </linearGradient>
      </defs>
      {name === 'language' && (
        <g className={s.globe}>
          <circle cx="12" cy="12" r="9.5" fill={glass} />
          <ellipse
            className={s.longitude}
            cx="12"
            cy="12"
            rx="4.3"
            ry="9.5"
            strokeWidth="1.3"
          />
          <path
            d="M3 9.5Q12 12 21 9.5M3.4 15Q12 17.4 20.6 15"
            strokeWidth="1.25"
          />
        </g>
      )}
      {name === 'light' && (
        <g key="sun" className={s.day}>
          <circle cx="12" cy="12" r="5.1" fill={glass} />
          <path
            className={s.rays}
            strokeWidth="1.8"
            d="M12 1.8v2.1M12 20.1v2.1M1.8 12h2.1M20.1 12h2.1M4.8 4.8l1.5 1.5M17.7 17.7l1.5 1.5M4.8 19.2l1.5-1.5M17.7 6.3l1.5-1.5"
          />
        </g>
      )}
      {name === 'dark' && (
        <g key="moon" className={s.night}>
          <path
            fill={glass}
            d="M20.9 14.4A9.2 9.2 0 0 1 9.6 3.1a9.25 9.25 0 1 0 11.3 11.3Z"
          />
          <path
            className={s.star}
            d="M17 2q.35 4.6 4.7 5Q17.35 7.4 17 12q-.35-4.6-4.7-5Q16.65 6.6 17 2Z"
            stroke="none"
            fill="currentColor"
          />
        </g>
      )}
      {name === 'download' && (
        <>
          <path
            className={s.tray}
            fill={glass}
            d="M3 15.5c0-1 .6-1.5 1.6-1.5H7l2.3 2.6h5.4L17 14h2.4c1 0 1.6.5 1.6 1.5V18a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z"
          />
          <path
            className={s.arrow}
            strokeWidth="1.85"
            d="M12 2v10.5m-4.1-4L12 12.6l4.1-4.1"
          />
        </>
      )}
      {name === 'login' && (
        <>
          <path
            className={s.door}
            fill={glass}
            d="M10.5 6.2V5a2 2 0 0 1 2-2h5.3A3.2 3.2 0 0 1 21 6.2v11.6a3.2 3.2 0 0 1-3.2 3.2h-5.3a2 2 0 0 1-2-2v-1.2"
          />
          <path
            className={s.enter}
            strokeWidth="1.8"
            d="M2 12h13m-4-4 4 4-4 4"
          />
        </>
      )}
      {name === 'menu' && (
        <g strokeWidth="1.85">
          <path className={s.upper} d="M3 8.5h18" />
          <path className={s.lower} d="M3 15.5h18" />
        </g>
      )}
    </svg>
  )
}
