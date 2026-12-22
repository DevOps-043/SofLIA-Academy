"use client";

import glass from "@/core/components/panel/AcademyGlass.module.css";
import { AcademyWave, trackGlass } from "@/core/components/panel/AcademyWave";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ArrowUpRight, BookOpen, type LucideIcon } from "lucide-react";
import type { LiveCourse } from "@/features/live/types";
import card from "@/features/live/in-live/MediaCard.module.css";

interface InstructorCourseCardProps {
  course: LiveCourse;
  href: string;
  /** Herramienta que abre la tarjeta (Contenido, Estadísticas…). */
  toolLabel: string;
  toolIcon: LucideIcon;
  ctaLabel: string;
  caption: string;
  index?: number;
  children?: ReactNode;
}

type CardStyle = CSSProperties & { "--card-delay": string };

/** Tarjeta de curso del instructor con el lenguaje de las tarjetas de curso del dashboard. */
export function InstructorCourseCard({
  course, href, toolLabel, toolIcon: ToolIcon, ctaLabel, caption, index = 0, children,
}: InstructorCourseCardProps) {
  return (
    <article onPointerMove={trackGlass} className={`${glass.glint} ${card.card} ${card.grid}`} style={{ "--card-delay": `${Math.min(index, 8) * 50}ms` } as CardStyle}>
      <Link className={card.clickTarget} href={href} aria-label={course.title} />
      <div className={card.media}>
        {course.thumbnail_url ? (
          <Image
            src={course.thumbnail_url} alt="" fill priority={index < 4} className={card.image}
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 25vw"
          />
        ) : (
          <div className={card.mediaFallback} aria-hidden="true"><AcademyWave still /><BookOpen /></div>
        )}
        <span className={card.mediaShade} aria-hidden="true" />
        <span className={card.status}><ToolIcon aria-hidden="true" />{toolLabel}</span>
      </div>
      <div className={card.content}>
        <p className={card.course}>{caption}</p>
        <h3 className={card.title}>{course.title}</h3>
        {course.description && <p className="line-clamp-2 text-sm">{course.description}</p>}
        <div className={card.footer}>
          {children}
          <div className={card.bottomLine}>
            <span className={card.cta}>{ctaLabel}<ArrowUpRight className={card.ctaIcon} aria-hidden="true" /></span>
          </div>
        </div>
      </div>
    </article>
  );
}
