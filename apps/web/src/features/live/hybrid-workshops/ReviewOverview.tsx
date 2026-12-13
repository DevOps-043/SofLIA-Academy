"use client";

import { useState } from "react";
import { BookOpen, Radio } from "lucide-react";
import type { HybridReview } from "./types";
import { useHybridLabels } from "./useHybridLabels";
import styles from "./HybridWorkshops.module.css";

const DESCRIPTION_PREVIEW_CHARS = 320;

/** Portada de la revisión: estado, título, nivel y descripción del curso. */
export function ReviewOverview({ review }: { review: HybridReview }) {
  const { t, status, revision, level } = useHybridLabels();
  const [expanded, setExpanded] = useState(false);
  const { course, source } = review.publication;
  const long = course.description.length > DESCRIPTION_PREVIEW_CHARS;

  return <header className={styles.overview}>
    <div className={styles.badges}>
      <span className={styles.status} data-status={review.status}>{status(review.status)}</span>
      <span className={styles.pill}>{revision(source.revision)}</span>
      <span className={styles.kindLive}><Radio aria-hidden="true" /> {t("hybridWorkspace.hybridBadge", "Taller híbrido")}</span>
      <span className={styles.pill}><BookOpen aria-hidden="true" /> {course.category} · {level(course.level)}</span>
    </div>
    <h2 className={styles.courseTitle}>{course.title}</h2>
    {course.description && <>
      <p className={`${styles.description} ${long && !expanded ? styles.clamped : ""}`}>{course.description}</p>
      {long && <button type="button" className={styles.textButton} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        {expanded ? t("hybridWorkspace.showLess", "Ver menos") : t("hybridWorkspace.showMore", "Ver descripción completa")}
      </button>}
    </>}
  </header>;
}
