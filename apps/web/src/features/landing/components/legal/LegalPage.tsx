'use client'

import {
  ArrowRight,
  BookOpenText,
  FileCheck2,
  LockKeyhole,
  Mail,
  Scale,
  ShieldCheck,
} from 'lucide-react'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getLegalDocument } from '@/features/auth/components/LegalDocumentsModal/LegalDocumentsModal.data'
import { PublicLayout } from '@/features/landing/components/home/PublicLayout'
import surface from '../home/PublicSurface.module.css'

import styles from './LegalPage.module.css'

type LegalPageKind = 'privacy' | 'terms'
type SupportedLocale = 'es' | 'en' | 'pt'

interface LegalPageProps {
  kind: LegalPageKind
}

const UI_COPY = {
  es: {
    legal: 'Centro legal',
    current: 'Documento vigente',
    version: 'Versión 2.0',
    effective: 'Vigente desde el 27 de julio de 2026',

    contents: 'En este documento',
    contentsMobile: 'Explorar secciones',

    read: 'Lectura clara',
    contact: '¿Necesita una aclaración?',
    contactCopy:
      'Nuestro equipo puede orientar solicitudes de privacidad, cancelación, contratación o soporte.',
    contactAction: 'Contactar a SofLIA',
    emailAction: 'Escribir a soporte',
    switchLabel: 'Documentos legales',
    terms: {
      label: 'Términos',

      fallback:
        'Condiciones para utilizar SofLIA y sus funciones educativas y de inteligencia artificial.',
      highlights: [
        [
          'Contrato transparente',
          'Alcance, pagos, renovación y cancelación sin letra pequeña.',
        ],
        [
          'IA con supervisión',
          'Los resultados se verifican y nunca sustituyen criterio profesional.',
        ],
        [
          'Remedios preservados',
          'Los derechos obligatorios de consumidores permanecen intactos.',
        ],
      ],
    },
    privacy: {
      label: 'Privacidad',

      fallback:
        'Qué información trata SofLIA, para qué se utiliza y cómo puede ejercer control sobre ella.',
      highlights: [
        [
          'Finalidades delimitadas',
          'Cada categoría de datos responde a un propósito informado.',
        ],
        [
          'Control efectivo',
          'ARCO, revocación y oposición con procedimiento y plazos claros.',
        ],
        [
          'Seguridad por diseño',
          'Acceso limitado, confidencialidad y respuesta ante incidentes.',
        ],
      ],
    },
  },
  en: {
    legal: 'Legal center',
    current: 'Current document',
    version: 'Version 2.0',
    effective: 'Effective July 27, 2026',

    contents: 'In this document',
    contentsMobile: 'Explore sections',

    read: 'Clear reading',
    contact: 'Need clarification?',
    contactCopy:
      'Our team can guide privacy, cancellation, contracting, or support requests.',
    contactAction: 'Contact SofLIA',
    emailAction: 'Email support',
    switchLabel: 'Legal documents',
    terms: {
      label: 'Terms',

      fallback:
        'Conditions for using SofLIA and its educational and artificial intelligence features.',
      highlights: [
        [
          'Transparent contract',
          'Scope, payments, renewal, and cancellation without fine print.',
        ],
        [
          'Human-led AI',
          'Outputs must be verified and never replace professional judgment.',
        ],
        [
          'Rights preserved',
          'Mandatory consumer protections remain fully available.',
        ],
      ],
    },
    privacy: {
      label: 'Privacy',

      fallback:
        'What SofLIA processes, why it is used, and how you can stay in control.',
      highlights: [
        [
          'Defined purposes',
          'Every data category has a disclosed and limited purpose.',
        ],
        [
          'Effective control',
          'Access, deletion, objection, and withdrawal with a clear process.',
        ],
        [
          'Security by design',
          'Limited access, confidentiality, and incident response.',
        ],
      ],
    },
  },
  pt: {
    legal: 'Centro jurídico',
    current: 'Documento vigente',
    version: 'Versão 2.0',
    effective: 'Vigente desde 27 de julho de 2026',

    contents: 'Neste documento',
    contentsMobile: 'Explorar seções',

    read: 'Leitura clara',
    contact: 'Precisa de esclarecimento?',
    contactCopy:
      'Nossa equipe pode orientar solicitações de privacidade, cancelamento, contratação ou suporte.',
    contactAction: 'Contatar a SofLIA',
    emailAction: 'Escrever ao suporte',
    switchLabel: 'Documentos jurídicos',
    terms: {
      label: 'Termos',

      fallback:
        'Condições para usar a SofLIA e seus recursos educacionais e de inteligência artificial.',
      highlights: [
        [
          'Contrato transparente',
          'Escopo, pagamentos, renovação e cancelamento sem letras miúdas.',
        ],
        [
          'IA com supervisão',
          'Os resultados devem ser verificados e não substituem critério profissional.',
        ],
        [
          'Direitos preservados',
          'As proteções obrigatórias do consumidor permanecem disponíveis.',
        ],
      ],
    },
    privacy: {
      label: 'Privacidade',

      fallback:
        'Quais dados a SofLIA trata, por que são usados e como você mantém o controle.',
      highlights: [
        [
          'Finalidades definidas',
          'Cada categoria de dados possui uma finalidade informada e limitada.',
        ],
        [
          'Controle efetivo',
          'Acesso, exclusão, oposição e revogação com processo claro.',
        ],
        [
          'Segurança por design',
          'Acesso limitado, confidencialidade e resposta a incidentes.',
        ],
      ],
    },
  },
} as const

const HIGHLIGHT_ICONS = {
  terms: [FileCheck2, ShieldCheck, Scale],
  privacy: [BookOpenText, LockKeyhole, ShieldCheck],
} as const

function resolveLocale(language: string): SupportedLocale {
  if (language.startsWith('en')) return 'en'
  if (language.startsWith('pt')) return 'pt'
  return 'es'
}

export function LegalPage({ kind }: LegalPageProps) {
  const { t, i18n } = useTranslation('legal')

  const legalDocument = getLegalDocument(t, kind)
  const locale = resolveLocale(i18n.resolvedLanguage ?? i18n.language)
  const copy = UI_COPY[locale]
  const kindCopy = copy[kind]
  const otherKind: LegalPageKind = kind === 'privacy' ? 'terms' : 'privacy'
  const documentRef = useRef<HTMLDivElement>(null)
  const [activeSection, setActiveSection] = useState(1)

  const rail = useRef<HTMLElement>(null)
  useEffect(() => {
    const sections =
      documentRef.current?.querySelectorAll<HTMLElement>('[data-section]')
    if (!sections?.length) return
    let frame = 0
    const update = () => {
      frame = 0
      let current = sections[0]
      for (const section of sections) {
        if (
          section.getBoundingClientRect().top >
          Math.max(145, window.innerHeight * 0.3)
        )
          break
        current = section
      }
      setActiveSection(Number(current.dataset.section))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      cancelAnimationFrame(frame)
    }
  }, [kind, locale])
  useEffect(() => {
    const nav = rail.current
    const item = nav?.querySelector<HTMLElement>('[aria-current]')
    if (!nav || !item || nav.matches(':focus-within')) return
    if (
      item.offsetTop < nav.scrollTop ||
      item.offsetTop + item.offsetHeight > nav.scrollTop + nav.clientHeight
    )
      nav.scrollTop = item.offsetTop - nav.clientHeight * 0.35
  }, [activeSection])
  const links = legalDocument.sections.map((section) => (
    <a
      key={section.number}
      href={'#legal-section-' + section.number}
      aria-current={activeSection === section.number ? 'location' : undefined}
      onClick={(e) => {
        const details = e.currentTarget.closest('details')
        if (details) details.open = false
      }}
    >
      <span>{String(section.number).padStart(2, '0')}</span>
      {section.title}
    </a>
  ))
  return (
    <PublicLayout>
      <div className={surface.wrap}>
        <header className={styles.head}>
          <div className={surface.intro}>
            <p>{copy.legal}</p>
            <h1>{legalDocument.title}</h1>
            <p>{legalDocument.summary ?? kindCopy.fallback}</p>
            <div className={styles.meta}>
              {copy.version} · {copy.effective}
            </div>
          </div>
          <nav aria-label={copy.switchLabel} className={styles.tabs}>
            {(['privacy', 'terms'] as const).map((k) => (
              <Link
                key={k}
                href={'/' + k}
                aria-current={kind === k ? 'page' : undefined}
              >
                {copy[k].label}
              </Link>
            ))}
          </nav>
        </header>
        <section
          className={[styles.band, surface.detail].join(' ')}
          aria-label={copy.read}
        >
          {kindCopy.highlights.map(([title, description], i) => {
            const Icon = HIGHLIGHT_ICONS[kind][i]
            return (
              <article key={title}>
                <Icon size={21} strokeWidth={1.5} aria-hidden />
                <h2>{title}</h2>
                <p>{description}</p>
              </article>
            )
          })}
        </section>
        <div ref={documentRef} className={styles.layout}>
          <aside className={styles.rail}>
            <div>
              {copy.contents}
              <span>
                {activeSection} / {links.length}
              </span>
            </div>
            <div className={styles.meter}>
              <i
                style={{
                  transform: 'scaleX(' + activeSection / links.length + ')',
                }}
              />
            </div>
            <nav ref={rail} aria-label={copy.contents}>
              {links}
            </nav>
          </aside>
          <details className={styles.mobile}>
            <summary>{copy.contentsMobile}</summary>
            <nav aria-label={copy.contents}>{links}</nav>
          </details>
          <article className={styles.document}>
            {legalDocument.sections.map((section) => (
              <section
                key={section.number}
                id={'legal-section-' + section.number}
                data-section={section.number}
              >
                <h2>
                  <span>{String(section.number).padStart(2, '0')}</span>
                  {section.title}
                </h2>
                <p>{section.content}</p>
                {section.list?.length ? (
                  <ul>
                    {section.list.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </article>
        </div>
        <section className={styles.contact}>
          <h2>{copy.contact}</h2>
          <p>{copy.contactCopy}</p>
          <Link href="/contact">
            {copy.contactAction}
            <ArrowRight size={16} aria-hidden />
          </Link>
          <a href="mailto:soporte@soflia.com">
            <Mail size={16} aria-hidden />
            {copy.emailAction}
          </a>
          <Link href={'/' + otherKind}>
            {copy[otherKind].label}
            <ArrowRight size={16} aria-hidden />
          </Link>
        </section>
      </div>
    </PublicLayout>
  )
}
