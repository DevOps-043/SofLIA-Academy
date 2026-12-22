"use client";

import glass from "@/core/components/panel/AcademyGlass.module.css";
import { AcademyWave, trackGlass } from "@/core/components/panel/AcademyWave";
import { useMotionSafe } from "@/lib/utils/motion";
import Image from "next/image";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, Clock3, Presentation, Radio, Users } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { sessionStatusLabel } from "../session-presentation";
import type { LiveSession } from "../types";
import { sessionDateParts } from "./session-format";
import styles from "./SessionDetails.module.css";

interface SessionDetailsHeroProps {
  session: LiveSession;
  now: number;
  /** Acción principal (abrir Hub) o el estado de cierre. */
  children?: ReactNode;
}

export function SessionDetailsHero({ session, now, children }: SessionDetailsHeroProps) {
  const { t, i18n } = useTranslation("instructor");
  const { disableHeavy } = useMotionSafe();
  const live = session.status === "live";
  const webinar = session.session_type === "webinar";
  const date = sessionDateParts(session.starts_at, i18n.language);
  const typeLabel = webinar ? t("inLive.card.webinar", "Webinar") : t("inLive.card.meeting", "Reunión");

  return (
    <header onPointerMove={trackGlass} className={cn(glass.hero, glass.glint, styles.hero, live && styles.isLive)}>
      {session.course_thumbnail_url && (
        <div className={styles.heroImage} aria-hidden="true">
          <Image src={session.course_thumbnail_url} alt="" fill priority sizes="(max-width: 1024px) 100vw, 75vw" />
        </div>
      )}
      <span className={styles.heroShade} aria-hidden="true" />

      {!session.course_thumbnail_url && <AcademyWave still={disableHeavy} />}
      <div className={styles.badges}>
        <span className={cn(styles.badge, live && styles.badgeLive)}>
          {live ? <span className={styles.liveDot} aria-hidden="true" /> : <Radio size={12} aria-hidden="true" />}
          {`${typeLabel} · ${sessionStatusLabel(session, now)}`}
        </span>
        {session.course_title && <span className={styles.badge}>{session.course_title}</span>}
      </div>

      <p className={styles.eyebrow}>{t("inLive.details.eyebrow", "Sesión síncrona · Soflia Hub")}</p>
      <h1 className={styles.title}>{session.title}</h1>

      <ul className={styles.meta}>
        <li><CalendarDays aria-hidden="true" /> {date.weekday} {date.full}</li>
        <li><Clock3 aria-hidden="true" /> {t("inLive.card.minutes", { count: session.duration_minutes, defaultValue: "{{count}} min" })}</li>
        <li>
          {webinar ? <Presentation aria-hidden="true" /> : <Users aria-hidden="true" />}
          {typeLabel}
        </li>
      </ul>

      {children && <div className={styles.launch}>{children}</div>}
    </header>
  );
}
