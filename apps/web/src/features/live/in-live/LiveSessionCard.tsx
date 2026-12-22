"use client";

import glass from "@/core/components/panel/AcademyGlass.module.css";
import { AcademyWave, trackGlass } from "@/core/components/panel/AcademyWave";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, CalendarClock, MonitorPlay, Presentation, Radio, Users } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { buildHubSessionLink } from "../hub-link";
import { sessionStatusLabel } from "../session-presentation";
import type { LiveSession } from "../types";
import {
  describeSessionTiming, formatRelativeSpan, isJoinablePhase, sessionProgressPercent, type SessionTimingState,
} from "./session-timing";
import { sessionDateParts } from "./session-format";
import styles from "./MediaCard.module.css";

export type LiveSessionCardVariant = "grid" | "list";

interface LiveSessionCardProps {
  session: LiveSession;
  orgSlug: string;
  now: number;
  variant?: LiveSessionCardVariant;
  detailsHref?: string;
  /** Prioriza la carga de las primeras imágenes visibles y escalona la entrada. */
  index?: number;
}

type CardStyle = CSSProperties & { "--card-delay": string };

/** Tarjeta de sesión con el lenguaje de las tarjetas de curso del dashboard. */
export function LiveSessionCard({ session, orgSlug, now, variant = "grid", detailsHref, index = 0 }: LiveSessionCardProps) {
  const { t, i18n } = useTranslation("instructor");
  const timing = describeSessionTiming(session, now);
  const date = sessionDateParts(session.starts_at, i18n.language);
  const webinar = session.session_type === "webinar";
  const live = timing.phase === "live";
  const starting = timing.phase === "starting";
  const joinable = isJoinablePhase(timing.phase);
  const progress = sessionProgressPercent(session, timing);
  const href = detailsHref ?? `/${orgSlug}/live/${session.id}`;
  const history = timing.phase === "ended" || timing.phase === "overdue";
  const action = history ? "Detalles y grabaciones" : t("inLive.card.details", "Ver detalles");
  const instructor = session.session_instructor_name || session.course_instructor_name;
  const typeLabel = webinar ? t("inLive.card.webinar", "Webinar") : t("inLive.card.meeting", "Reunión");
  const titleId = `live-session-${session.id}`;

  const [metaLabel, metaValue] = live
    ? [t("inLive.card.streaming", "En transmisión"), t("inLive.card.elapsed", {
      elapsed: Math.max(-timing.minutesFromStart, 0), total: session.duration_minutes,
      defaultValue: "{{elapsed}} de {{total}} min",
    })]
    : starting && timing.minutesFromStart > 0
      ? [t("inLive.card.startsIn", { time: formatRelativeSpan(timing.minutesFromStart), defaultValue: "Comienza en {{time}}" }), date.time]
      : [`${date.weekday} ${date.day} ${date.month}`, `${date.time} · ${t("inLive.card.minutes", { count: session.duration_minutes, defaultValue: "{{count}} min" })}`];

  return (
    <article
      onPointerMove={trackGlass}
      className={cn(glass.glint, styles.card, styles[variant], live && styles.isLive, starting && styles.isStarting, !joinable && styles.isClosed)}
      style={{ "--card-delay": `${Math.min(index, 8) * 50}ms` } as CardStyle}
      aria-labelledby={titleId}
    >
      {live && <span className={styles.liveHalo} aria-hidden="true" />}
      <Link className={styles.clickTarget} href={history ? `${href}#grabaciones` : href} aria-label={`${action}: ${session.title}`} />

      <div className={styles.media}>
        {session.course_thumbnail_url ? (
          <Image
            src={session.course_thumbnail_url}
            alt=""
            fill
            priority={index < 4}
            className={styles.image}
            sizes={variant === "list" ? "160px" : "(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 25vw"}
          />
        ) : (
          <div className={styles.mediaFallback} aria-hidden="true"><AcademyWave still /><Radio /></div>
        )}
        <span className={styles.mediaShade} aria-hidden="true" />
        {live && <span className={styles.scanline} aria-hidden="true" />}
        <StatusPill session={session} timing={timing} now={now} />
        {variant === "grid" && (
          <span className={styles.typePill}>
            {webinar ? <Presentation aria-hidden="true" /> : <Users aria-hidden="true" />}
            {typeLabel}
          </span>
        )}
      </div>

      <div className={styles.content}>
        <p className={styles.course}>{session.course_title || t("inLive.card.courseFallback", "Sesión del curso")}</p>
        <h3 id={titleId} className={styles.title}>{session.title}</h3>
        {instructor && <p className={styles.instructor}>{instructor}</p>}

        <div className={styles.footer}>
          <div className={styles.meta}>
            <span>{metaLabel}</span>
            <span className={styles.metaValue}>{metaValue}</span>
          </div>
          <div className={styles.track} aria-hidden="true">
            <div className={styles.bar} style={{ width: `${progress}%` }} />
          </div>
          <div className={styles.bottomLine}>
            <span className={styles.secondaryInfo}>
              {variant === "list" ? typeLabel : <><CalendarClock aria-hidden="true" /> {date.full}</>}
            </span>
            {joinable ? (
              <a className={cn(styles.cta, (live || starting) && styles.ctaHot)} href={buildHubSessionLink(orgSlug, session.id)}>
                {live && <MonitorPlay aria-hidden="true" />}
                {live ? t("inLive.card.joinLive", "Entrar a la transmisión") : t("hubLaunch.open", "Abrir Soflia Hub")}
                <ArrowUpRight className={styles.ctaIcon} aria-hidden="true" />
              </a>
            ) : (
              <span className={styles.cta}>
                {action}
                <ArrowUpRight className={styles.ctaIcon} aria-hidden="true" />
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

function StatusPill({ session, timing, now }: { session: LiveSession; timing: SessionTimingState; now: number }) {
  const { t } = useTranslation("instructor");
  if (timing.phase === "live") {
    return (
      <span className={cn(styles.status, styles.statusLive)}>
        <span className={styles.liveDot} aria-hidden="true" />
        {t("inLive.card.live", "En vivo")}
        <span className={styles.equalizer} aria-hidden="true"><i /><i /><i /></span>
      </span>
    );
  }
  if (timing.phase === "starting" && timing.minutesFromStart > 0) {
    return (
      <span className={cn(styles.status, styles.statusStarting)}>
        <span className={styles.startDot} aria-hidden="true" />
        {t("inLive.card.soon", "Muy pronto")}
      </span>
    );
  }
  return (
    <span className={cn(styles.status, timing.phase === "cancelled" && styles.statusMuted)}>
      <Radio aria-hidden="true" />
      {sessionStatusLabel(session, now)}
    </span>
  );
}
