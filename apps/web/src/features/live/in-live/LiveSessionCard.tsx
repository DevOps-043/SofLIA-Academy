"use client";

import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, CalendarDays, Clock3, MonitorPlay, Presentation, Radio, UserRound, Users } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { buildHubSessionLink } from "../hub-link";
import { sessionStatusLabel } from "../session-presentation";
import type { LiveSession } from "../types";
import { describeSessionTiming, formatRelativeSpan, isJoinablePhase, type SessionTimingState } from "./session-timing";
import { sessionDateParts } from "./session-format";
import styles from "./LiveSessionCard.module.css";

export type LiveSessionCardVariant = "grid" | "list" | "featured";

interface LiveSessionCardProps {
  session: LiveSession;
  orgSlug: string;
  now: number;
  variant?: LiveSessionCardVariant;
  detailsHref?: string;
  /** Prioriza la carga de las primeras imágenes visibles. */
  index?: number;
}

type CardStyle = CSSProperties & { "--card-delay": string };

export function LiveSessionCard({ session, orgSlug, now, variant = "grid", detailsHref, index = 0 }: LiveSessionCardProps) {
  const { t, i18n } = useTranslation("instructor");
  const timing = describeSessionTiming(session, now);
  const date = sessionDateParts(session.starts_at, i18n.language);
  const webinar = session.session_type === "webinar";
  const live = timing.phase === "live";
  const joinable = isJoinablePhase(timing.phase);
  const href = detailsHref ?? `/${orgSlug}/live/${session.id}`;
  const instructor = session.session_instructor_name || session.course_instructor_name;

  return (
    <article
      className={cn(styles.card, styles[variant], live && styles.isLive, timing.phase === "starting" && styles.isStarting,
        !joinable && styles.isClosed)}
      style={{ "--card-delay": `${Math.min(index, 8) * 45}ms` } as CardStyle}
      aria-labelledby={`live-session-${session.id}`}
    >
      {live && <span className={styles.liveHalo} aria-hidden="true" />}
      <div className={styles.media}>
        {session.course_thumbnail_url ? (
          <Image
            src={session.course_thumbnail_url}
            alt=""
            fill
            priority={index < 3}
            sizes={variant === "list" ? "160px" : variant === "featured" ? "(max-width: 768px) 100vw, 40vw" : "(max-width: 768px) 100vw, (max-width: 1280px) 50vw, 33vw"}
          />
        ) : (
          <div className={styles.mediaFallback} aria-hidden="true">
            <Radio />
          </div>
        )}
        <span className={styles.mediaShade} aria-hidden="true" />
        {live && <span className={styles.scanline} aria-hidden="true" />}
        <StatusBadge session={session} timing={timing} now={now} />
        {variant !== "list" && (
          <span className={styles.typeChip}>
            {webinar ? <Presentation aria-hidden="true" /> : <Users aria-hidden="true" />}
            {webinar ? t("inLive.card.webinar", "Webinar") : t("inLive.card.meeting", "Reunión")}
          </span>
        )}
        {variant !== "list" && (
          <span className={styles.dateTile} aria-hidden="true">
            <strong>{date.day}</strong>
            <span>{date.month}</span>
          </span>
        )}
      </div>

      <div className={styles.body}>
        <p className={styles.course}>{session.course_title || t("inLive.card.courseFallback", "Sesión del curso")}</p>
        <h3 id={`live-session-${session.id}`} className={styles.title}>{session.title}</h3>
        {variant === "featured" && session.description && <p className={styles.description}>{session.description}</p>}
        <ul className={styles.meta}>
          <li>
            <CalendarDays aria-hidden="true" />
            <span>{date.weekday} {date.full}</span>
          </li>
          <li>
            <Clock3 aria-hidden="true" />
            <span>{t("inLive.card.minutes", { count: session.duration_minutes, defaultValue: "{{count}} min" })}</span>
          </li>
          {instructor && (
            <li>
              <UserRound aria-hidden="true" />
              <span>{instructor}</span>
            </li>
          )}
          {variant === "list" && (
            <li>
              {webinar ? <Presentation aria-hidden="true" /> : <Users aria-hidden="true" />}
              <span>{webinar ? t("inLive.card.webinar", "Webinar") : t("inLive.card.meeting", "Reunión")}</span>
            </li>
          )}
        </ul>

        <div className={styles.actions}>
          {joinable && (
            <a className={cn(styles.join, (live || timing.phase === "starting") && styles.joinHot)} href={buildHubSessionLink(orgSlug, session.id)}>
              {live ? <MonitorPlay aria-hidden="true" /> : null}
              {live ? t("inLive.card.joinLive", "Entrar a la transmisión") : t("hubLaunch.open", "Abrir Soflia Hub")}
              <ArrowUpRight aria-hidden="true" />
            </a>
          )}
          <Link className={styles.details} href={href}>
            {t("inLive.card.details", "Ver detalles")}
          </Link>
        </div>
      </div>
    </article>
  );
}

function StatusBadge({ session, timing, now }: { session: LiveSession; timing: SessionTimingState; now: number }) {
  const { t } = useTranslation("instructor");
  if (timing.phase === "live") {
    return (
      <span className={cn(styles.badge, styles.badgeLive)}>
        <span className={styles.liveDot} aria-hidden="true" />
        {t("inLive.card.live", "En vivo")}
        <span className={styles.equalizer} aria-hidden="true"><i /><i /><i /></span>
      </span>
    );
  }
  if (timing.phase === "starting" && timing.minutesFromStart > 0) {
    return (
      <span className={cn(styles.badge, styles.badgeStarting)}>
        <span className={styles.startDot} aria-hidden="true" />
        {t("inLive.card.startsIn", { time: formatRelativeSpan(timing.minutesFromStart), defaultValue: "Comienza en {{time}}" })}
      </span>
    );
  }
  return (
    <span className={cn(styles.badge, timing.phase === "cancelled" && styles.badgeMuted)}>
      <Radio aria-hidden="true" />
      {sessionStatusLabel(session, now)}
    </span>
  );
}
