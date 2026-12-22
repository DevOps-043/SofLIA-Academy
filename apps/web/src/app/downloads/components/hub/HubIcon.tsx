import { useId } from 'react'

const paths = {
  assistant: [
    'M20 4Q21 19 36 20Q21 21 20 36Q19 21 4 20Q19 19 20 4Z',
    'M32 3v8M28 7h8M8 28v6M5 31h6',
  ],
  ecosystem: ['M20 3 36 12 20 21 4 12Z', 'M4 20 20 29 36 20M4 28 20 37 36 28'],
  connections: [
    'M5 7h18a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H13l-7 6v-6a4 4 0 0 1-3-4v-9q0-3 2-4Z',
    'M32 15q5 0 5 5v9q0 3-4 3v5l-7-5H16M10 15h10M10 19h5',
  ],
  desktop: [
    'M4 9q0-4 4-4h24q4 0 4 4v18q0 3-4 3H8q-4 0-4-4Z',
    'M20 30v5m-7 0h14M12 13l5 5-5 5m9 0h7',
  ],
  activity: [
    'M5 27a17 17 0 1 1 30 0L30 24a11 11 0 1 0-20 0Z',
    'M20 21 31 10M17 21a3 3 0 1 0 6 0 3 3 0 0 0-6 0M12 33h16',
  ],
  controls: [
    'M9 10a4 4 0 1 0 8 0 4 4 0 1 0-8 0M23 21a4 4 0 1 0 8 0 4 4 0 1 0-8 0M10 32a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
    'M4 10h5m8 0h19M4 21h19m8 0h5M4 32h6m8 0h18',
  ],
  system: ['M5 9h30v22H5Z', 'M5 16h30M10 12.5h1m4 0h1M15 23l4 3 6-6'],
  ram: [
    'M3 10H37V27H3Z',
    'M9 16v5m7-5v5m8-5v5m7-5v5M8 27v4m6-4v4m6-4v4m6-4v4m6-4v4',
  ],
  disk: ['M4 23 9 8h22l5 15v9H4Z', 'M4 23h32M9 28h2m4 0h2'],
  history: ['M5 20a15 15 0 1 1 4 10L5 26', 'M20 11v10l7 4M4 13v8h8'],
}
export function HubIcon({
  name,
  size = 40,
}: {
  name: keyof typeof paths
  size?: number
}) {
  const id = useId()
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={size < 30 ? 2.5 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--teal)" stopOpacity=".52" />
          <stop offset="1" stopColor="var(--teal)" stopOpacity=".04" />
        </linearGradient>
      </defs>
      <path d={paths[name][0]} fill={'url(#' + id + ')'} />
      <path d={paths[name][1]} stroke="var(--teal)" />
    </svg>
  )
}
