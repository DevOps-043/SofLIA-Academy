import { motion } from 'framer-motion'

const fingerprint = [
  'M6 22a18 18 0 0 1 36 0',
  'M3 29c4 0 7-2 7-7a14 14 0 1 1 28 0c0 8 2 11 5 13',
  'M5 34c6-1 9-6 9-12a10 10 0 0 1 20 0c0 8 2 13 6 17',
  'M9 38c6-3 9-9 9-16a6 6 0 0 1 12 0c0 10 2 16 6 20',
  'M14 41c6-5 8-11 8-19a2 2 0 0 1 4 0c0 12 2 18 5 22',
  'M20 43c2-3 3-6 4-9l2 10',
]
const profile = [
  'M34 9a19 19 0 1 0 6 28',
  'M30 19a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
  'M11 37c3-11 20-11 23 0',
  'M40 15v12M34 21h12',
]
export function AccessSeal({ register = false }: { register?: boolean }) {
  return (
    <svg
      data-access-seal
      aria-hidden="true"
      viewBox="0 0 48 48"
      width="48"
      height="48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(register ? profile : fingerprint).map((d, i) => (
        <motion.path
          key={d}
          d={d}
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 - i * 0.07 }}
          transition={{
            duration: 0.75,
            delay: 0.14 + i * 0.055,
            ease: 'easeOut',
          }}
        />
      ))}
    </svg>
  )
}
