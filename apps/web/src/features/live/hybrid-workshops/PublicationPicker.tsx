"use client";

import { FileStack, Inbox } from "lucide-react";
import type { PublicationItem } from "./types";
import { useHybridLabels } from "./useHybridLabels";
import styles from "./HybridWorkshops.module.css";

interface PublicationPickerProps {
  publications: PublicationItem[];
  selected?: string;
  disabled: boolean;
  onSelect: (publicationId: string) => void;
}

/** Publicaciones recibidas desde Architect; al elegir una se abre su revisión. */
export function PublicationPicker({ publications, selected, disabled, onSelect }: PublicationPickerProps) {
  const { t, status, revision } = useHybridLabels();
  if (!publications.length) return <div className={`${styles.card} ${styles.empty}`}>
    <Inbox aria-hidden="true" />
    <p>{t("hybridWorkspace.noPublications", "No hay publicaciones para revisar.")}</p>
  </div>;

  return <section aria-labelledby="hybrid-publications-title" className={styles.page}>
    <p id="hybrid-publications-title" className={styles.label}>
      {t("hybridWorkspace.publications", "Publicaciones de Architect")}
    </p>
    <ul className={styles.publications}>
      {publications.map(item => <li key={item.publication_id}>
        <button type="button" className={styles.publication} aria-pressed={selected === item.publication_id}
          disabled={disabled} onClick={() => onSelect(item.publication_id)}>
          <span className={styles.publicationTop}>
            <span className={styles.sectionIcon} aria-hidden="true"><FileStack /></span>
            <span className={styles.status} data-status={item.status}>{status(item.status)}</span>
          </span>
          <span className={styles.publicationTitle}>{item.title}</span>
          <span className={styles.muted}>{revision(item.revision)}</span>
        </button>
      </li>)}
    </ul>
  </section>;
}
