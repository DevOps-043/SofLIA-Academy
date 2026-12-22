'use client'

import * as Dialog from '@radix-ui/react-dialog'
import { HubIcon } from './HubIcon'
import { Mark } from '@/features/landing/components/home/PublicLayout'
import { Plus, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  formatMarkdownBold,
  parseReleaseNotes,
} from '../../services/downloads-page.service'
import type { ReleaseChangelog } from '../../types'
import styles from './pulse-hub.module.css'

interface PulseHubChangelogModalProps {
  loading?: boolean
  isOpen: boolean
  changelogs: ReleaseChangelog[]
  expandedVersions: Record<string, boolean>
  onToggleVersion: (version: string) => void
  onClose: () => void
}

export function PulseHubChangelogModal({
  loading,
  isOpen,
  changelogs,
  expandedVersions,
  onToggleVersion,
  onClose,
}: PulseHubChangelogModalProps) {
  const { t } = useTranslation('hub')
  const previousFocus = useRef<HTMLElement | null>(null)
  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Overlay className={styles.modalBackdrop} />
      <Dialog.Content
        className={styles.modalPanel}
        onOpenAutoFocus={() => {
          previousFocus.current = document.activeElement as HTMLElement
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          previousFocus.current?.focus({ preventScroll: true })
        }}
      >
        <header className={styles.modalHeader}>
          <span className={styles.hubMark}>
            <Mark product="Hub" size={52} />
          </span>
          <div>
            <Dialog.Title>{t('changelog.title')}</Dialog.Title>
            <Dialog.Description>{t('changelog.subtitle')}</Dialog.Description>
          </div>
          <Dialog.Close
            type="button"
            className={styles.modalClose}
            aria-label={t('changelog.close')}
          >
            <X size={19} strokeWidth={1.6} />
          </Dialog.Close>
        </header>

        <div className={styles.modalBody}>
          {changelogs.length === 0 ? (
            <p role="status" className={styles.modalEmpty}>
              {loading ? t('state.loading') : t('changelog.empty')}
            </p>
          ) : (
            changelogs.map((entry) => {
              const isExpanded = Boolean(expandedVersions[entry.version])
              const parsed = parseReleaseNotes(entry.notes)
              const sections = parsed.sections.filter(
                (section) => section.items.length > 0,
              )

              return (
                <div key={entry.version} className={styles.versionRow}>
                  <button
                    type="button"
                    className={styles.versionToggle}
                    onClick={() => onToggleVersion(entry.version)}
                    aria-expanded={isExpanded}
                    aria-label={t('changelog.toggleVersion', {
                      version: entry.version,
                    })}
                  >
                    <span className={styles.versionNode} aria-hidden="true" />
                    <span className={styles.versionTag}>{entry.version}</span>
                    <span className={styles.versionDate}>{entry.date}</span>
                    <motion.span
                      className={styles.versionChevron}
                      animate={{ rotate: isExpanded ? 45 : 0 }}
                      transition={{ duration: 0.2 }}
                      aria-hidden="true"
                    >
                      <Plus size={18} strokeWidth={1.6} />
                    </motion.span>
                  </button>

                  <AnimatePresence initial={false}>
                    {isExpanded ? (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div className={styles.versionContent}>
                          {sections.length === 0 ? (
                            <p className={styles.modalEmpty}>
                              {t('changelog.empty')}
                            </p>
                          ) : (
                            sections.map((section) => (
                              <div
                                key={section.key}
                                className={styles.versionSection}
                              >
                                <h4>
                                  <HubIcon
                                    size={21}
                                    name={
                                      section.key === 'added'
                                        ? 'assistant'
                                        : section.key === 'fixed'
                                          ? 'controls'
                                          : 'history'
                                    }
                                  />
                                  {section.label}
                                </h4>
                                <ul>
                                  {section.items.map((item) => (
                                    <li
                                      key={item}
                                      /* formatMarkdownBold escapes HTML before injecting <strong>. */
                                      dangerouslySetInnerHTML={{
                                        __html: formatMarkdownBold(item),
                                      }}
                                    />
                                  ))}
                                </ul>
                              </div>
                            ))
                          )}
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              )
            })
          )}
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}
