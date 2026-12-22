"use client";

import glass from "@/core/components/panel/AcademyGlass.module.css";
import { AcademyWave, trackGlass } from "@/core/components/panel/AcademyWave";
import { useMotionSafe } from "@/lib/utils/motion";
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
  const { disableHeavy } = useMotionSafe();
  return (
    <section onPointerMove={trackGlass} className={cn(glass.hero, glass.glint, inLive.hero, imageUrl && styles.heroWithImage)} aria-labelledby={titleId}>
      {imageUrl && (
        <div className={styles.heroImage} aria-hidden="true">
          <Image src={imageUrl} alt="" fill priority sizes="(max-width: 1024px) 100vw, 75vw" />
        </div>
      )}
      <AcademyWave still={disableHeavy} />
      <div className={inLive.heroCopy} key={title}>
        <p className={inLive.eyebrow}><Icon aria-hidden="true" />{eyebrow}</p>
        <h1 id={titleId} className={inLive.heroTitle}>{title}</h1>
        {description && <p className={inLive.heroDescription}>{description}</p>}
      </div>
      {children && <div className={cn(inLive.heroActions, styles.panelActions)}>{children}</div>}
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
    <dl onPointerMove={trackGlass} className={cn(inLive.stats, glass.glint)} aria-label={label} style={{ "--stat-columns": items.length } as CSSProperties}>
      {items.map(({ icon: Icon, label: itemLabel, value }, index) => (
        <div key={itemLabel} className={inLive.stat} style={{ animationDelay: `${index * 50}ms` }}>
          <span className={inLive.statIcon} aria-hidden="true"><Icon /></span>
          <div><dt>{itemLabel}</dt><dd>{value}</dd></div>
        </div>
      ))}
    </dl>
  );
}
