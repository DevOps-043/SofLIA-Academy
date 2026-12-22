'use client'
import { Sculpture } from './Sculpture'
import { useRef, useState } from 'react'
import {
  motion,
  useSpring,
  useTransform,
  useMotionValueEvent,
  useReducedMotion,
  AnimatePresence,
} from 'motion/react'
import {
  ArrowRight,
  Plus,
  ScanSearch,
  Waypoints,
  ChartSpline,
} from 'lucide-react'

import { useLanguage } from '@/core/providers/I18nProvider'
import { EcosystemFlow } from './EcosystemFlow'
import { PrincipleIcon } from './PrincipleIcon'
import {
  PublicLayout,
  Heading,
  TitleWords,
  ContactLink,
  Mark,
  usePageScroll,
} from './PublicLayout'
import { copy } from './evolutionCopy'
import s from './Evolution.module.css'

const parts = ['Checkup', 'Architect', 'Academy', 'Hub'] as const
const principles = ['memory', 'governance', 'evidence'] as const

function Foundations({ labels }: { labels: typeof copy.es }) {
  return (
    <section className={s.section}>
      <div className={s.split}>
        <div className={s.method}>
          <span className={s.tag}>03 / {labels.support}</span>
          <Heading text={labels.foundations} />
          <p>{labels.context}</p>
        </div>
        <div className={s.principles}>
          {labels.principles.map(([title, text], i) => (
            <article key={title}>
              <PrincipleIcon kind={principles[i]} />
              <div>
                <h4>
                  <TitleWords text={title} />
                </h4>
                <p>{text}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function Questions({ labels }: { labels: typeof copy.es }) {
  const [active, setActive] = useState(-1)
  return (
    <section className={s.section} id="preguntas">
      <div className={s.split}>
        <div className={s.method}>
          <span className={s.tag}>04 / SofLIA</span>
          <Heading text={labels.nav[2]} />
        </div>
        <div className={s.faq}>
          {labels.faq.map(([q, a], i) => {
            const open = active === i
            return (
              <div key={q}>
                <button
                  aria-expanded={open}
                  aria-controls={'answer-' + i}
                  onClick={() => setActive(open ? -1 : i)}
                >
                  {q}
                  <Plus size={20} />
                </button>
                <div
                  id={'answer-' + i}
                  aria-hidden={!open}
                  className={s.answer}
                >
                  <div>
                    <p>{a}</p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

const stages = [ScanSearch, Waypoints, ChartSpline]
const route = 'M60 32C145 -24 155 88 240 32S335 88 420 32'

function Methodology({ labels }: { labels: typeof copy.es }) {
  const first = useRef<HTMLDivElement>(null)
  const second = useRef<HTMLDivElement>(null)
  // Each range ends at the next heading, even as the translated copy wraps.
  const offset: ['start 46%', 'end 46%'] = ['start 46%', 'end 46%']
  const a = usePageScroll({ target: first, offset })
  const b = usePageScroll({ target: second, offset })
  const distance = useTransform(
    () => (a.scrollYProgress.get() + b.scrollYProgress.get()) / 2,
  )
  const progress = useSpring(distance, { stiffness: 160, damping: 27 })
  const reduced = useReducedMotion()
  const [active, setActive] = useState(0)
  useMotionValueEvent(distance, 'change', (value) =>
    setActive(Math.round(value * 2)),
  )
  return (
    <section className={s.section} id="metodologia">
      <div className={s.split}>
        <div className={s.method}>
          <span className={s.tag}>02 / {labels.nav[1]}</span>
          <Heading text={labels.method} />
          <p>{labels.model}</p>
          <div className={s.route} role="group" aria-label={labels.nav[1]}>
            <svg viewBox="0 0 480 64" fill="none" aria-hidden>
              <path d={route} stroke="var(--line)" strokeWidth="2" />
              <motion.path
                d={route}
                stroke="var(--teal)"
                strokeWidth="2"
                strokeLinecap="round"
                style={{ pathLength: reduced ? distance : progress }}
              />
            </svg>
            {labels.steps.map(([title], i) => {
              const Icon = stages[i]
              return (
                <a
                  key={title}
                  href={'#metodo-' + i}
                  aria-current={active === i ? 'step' : undefined}
                >
                  <span>
                    <Icon size={21} strokeWidth={1.6} />
                  </span>
                  {title}
                </a>
              )
            })}
          </div>
        </div>
        <div>
          <span className={s.tag}>{labels.example}</span>
          <h3>
            <TitleWords text={labels.caseTitle} />
          </h3>
          <div className={s.steps}>
            {labels.steps.map(([title, body], i) => (
              <div
                key={title}
                id={'metodo-' + i}
                ref={i === 0 ? first : i === 1 ? second : undefined}
                data-current={active === i}
                tabIndex={-1}
              >
                {i < 2 && (
                  <motion.div
                    aria-hidden
                    className={s.trace}
                    style={{
                      scaleY: i === 0 ? a.scrollYProgress : b.scrollYProgress,
                    }}
                  />
                )}
                <b>0{i + 1}</b>
                <h4>
                  <TitleWords text={title} />
                </h4>
                <p>{body}</p>
                <small>
                  {labels.measure} · {labels.metrics[i]}
                </small>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

export function SofliaHome() {
  const { language } = useLanguage()

  const c = copy[language] ?? copy.es
  const [selected, select] = useState(0)
  const { scrollYProgress } = usePageScroll()
  const depth = useSpring(scrollYProgress, { stiffness: 100, damping: 24 })
  const bgX = useTransform(
    depth,
    [0, 0.35, 0.68, 1],
    ['0%', '-22%', '-5%', '-17%'],
  )
  const reduced = useReducedMotion()
  return (
    <PublicLayout home>
      <motion.div
        aria-hidden
        className={s.ambient}
        style={{ x: reduced ? 0 : bgX }}
      />
      <div className={s.intro} data-intro>
        <div className={s.hero}>
          <div className={s.copy}>
            <span className={s.tag}>Workforce Evolution</span>
            <h1>
              <TitleWords text={c.title} />{' '}
              <em>
                <TitleWords text={c.accent} />
              </em>
            </h1>
            <p>{c.intro}</p>
            <ContactLink />
          </div>
          <Sculpture />
        </div>
      </div>
      <section id="sistema" className={s.section}>
        <div className={s.lead}>
          <div>
            <span className={s.tag}>01 / {c.nav[0]}</span>
            <Heading text={c.question} />
          </div>
          <p>{c.ecosystem}</p>
        </div>
        <div className={s.split} id="servicios">
          <div
            className={s.options}
            onPointerMove={(e) => {
              if (reduced || e.pointerType !== 'mouse') return
              const rect = e.currentTarget.getBoundingClientRect()
              e.currentTarget.style.setProperty(
                '--spot',
                e.clientX - rect.left + 'px ' + (e.clientY - rect.top) + 'px',
              )
            }}
          >
            {parts.map((name, i) => (
              <button
                key={name}
                onClick={() => select(i)}
                aria-controls="ecosystem-detail"
                aria-pressed={selected === i}
              >
                <Mark size={44} product={name} />
                <span>
                  SofLIA {name}
                  <small>{c.labels[i]}</small>
                </span>
                <ArrowRight size={20} />
                {selected === i && (
                  <motion.i
                    aria-hidden
                    layoutId="choice"
                    transition={{
                      type: 'spring',
                      stiffness: 300,
                      damping: 34,
                    }}
                  />
                )}
              </button>
            ))}
          </div>
          <div className={s.detail} id="ecosystem-detail" aria-live="polite">
            <div className={s.productStage}>
              <EcosystemFlow selected={selected} />
              <Sculpture inline product={parts[selected]} />
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={selected}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -6 }}
                transition={{ duration: 0.14 }}
              >
                <h3>
                  <TitleWords text={c.options[selected]} />
                </h3>
                <p>{c.descriptions[selected]}</p>
                <aside>
                  <strong>{c.practice}</strong>
                  <p>{c.situations[selected]}</p>
                </aside>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </section>

      <Methodology labels={c} />
      <Foundations labels={c} />
      <Questions labels={c} />
    </PublicLayout>
  )
}
