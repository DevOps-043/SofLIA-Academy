"use client";

import type { ReactNode } from "react";
import { cn } from "@/shared/utils/cn";
import styles from "./SessionMetrics.module.css";

/** Barra horizontal con CSS; el valor se muestra siempre como texto (la barra es decorativa). */
export function MetricBar({ label, value, percent, highlight = false }: { label: ReactNode; value: string; percent: number | null; highlight?: boolean }) {
  const width = Math.max(0, Math.min(100, percent ?? 0));
  return <li className={cn(styles.barRow, highlight && styles.barCorrect)}>
    <span className={styles.barLabel}><span>{label}</span><span className={styles.barValue}>{value}</span></span>
    <span className={styles.barTrack} aria-hidden="true"><span className={styles.barFill} style={{ display: "block", width: `${width}%` }} /></span>
  </li>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return <div className={styles.stat}>
    <dt>{label}</dt>
    <dd>{value}{hint && <span className={styles.statHint}>{hint}</span>}</dd>
  </div>;
}

export function MetricCard({ icon, title, wide = false, children, labelledBy }: { icon: ReactNode; title: string; wide?: boolean; children: ReactNode; labelledBy: string }) {
  return <section className={cn(styles.card, wide && styles.wide)} aria-labelledby={labelledBy}>
    <h3 id={labelledBy} className={styles.cardTitle}><span aria-hidden="true">{icon}</span>{title}</h3>
    {children}
  </section>;
}

/** Porcentaje legible: sin decimales innecesarios. */
export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}
