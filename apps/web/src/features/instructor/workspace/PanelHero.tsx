"use client";

import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import inLive from "@/features/live/in-live/InLive.module.css";
import styles from "./Workspace.module.css";

interface PanelHeroProps {
  eyebrow: string;
  title: string;
  description?: string;
  icon: LucideIcon;
  /** Imagen de fondo (p. ej. la portada del curso); se oscurece para conservar el contraste. */
  imageUrl?: string | null;
  titleId?: string;
  children?: ReactNode;
}

/** Hero del panel del instructor: mismo lenguaje que "Biblioteca de cursos" del panel de organización. */
export function PanelHero({ eyebrow, title, description, icon: Icon, imageUrl, titleId, children }: PanelHeroProps) {
  return (
    <section className={cn(inLive.hero, imageUrl && styles.heroWithImage)} aria-labelledby={titleId}>
      {imageUrl && (
        <div className={styles.heroImage} aria-hidden="true">
          <Image src={imageUrl} alt="" fill priority sizes="(max-width: 1024px) 100vw, 75vw" />
        </div>
      )}
      <div className={inLive.heroAtmosphere} aria-hidden="true" />
      <div className={inLive.heroRingLarge} aria-hidden="true" />
      <div className={inLive.heroRingSmall} aria-hidden="true" />
      <div className={inLive.heroDot} aria-hidden="true" />
      <div className={inLive.heroCopy}>
        <p className={inLive.eyebrow}>{eyebrow}</p>
        <h1 id={titleId} className={inLive.heroTitle}>{title}</h1>
        {description && <p className={inLive.heroDescription}>{description}</p>}
      </div>
      <div className={cn(inLive.heroActions, styles.panelActions)}>
        <span className={inLive.heroIcon} aria-hidden="true"><Icon /></span>
        {children}
      </div>
    </section>
  );
}

export interface PanelStat {
  icon: LucideIcon;
  label: string;
  value: string | number;
}

/** Franja de métricas con divisores, como en el catálogo de cursos. */
export function PanelStats({ items, label }: { items: PanelStat[]; label?: string }) {
  return (
    <dl className={inLive.stats} aria-label={label} style={{ "--stat-columns": items.length } as CSSProperties}>
      {items.map(({ icon: Icon, label: itemLabel, value }, index) => (
        <div key={itemLabel} className={inLive.stat} style={{ animationDelay: `${index * 50}ms` }}>
          <span className={inLive.statIcon} aria-hidden="true"><Icon /></span>
          <div><dt>{itemLabel}</dt><dd>{value}</dd></div>
        </div>
      ))}
    </dl>
  );
}
