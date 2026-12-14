"use client";

import { NotebookPen, Star, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SessionMetrics } from "../../session-metrics.contract";
import { formatPercent, MetricBar, MetricCard, Stat } from "./MetricPrimitives";
import styles from "./SessionMetrics.module.css";

function formatTime(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function AttendanceCard({ attendance }: { attendance: SessionMetrics["attendance"] }) {
  const { t } = useTranslation("instructor");
  const empty = t("sessionMetrics.empty");
  return <MetricCard icon={<Users />} title={t("sessionMetrics.attendance.title")} labelledBy="metrics-attendance">
    <dl className={styles.stats}>
      <Stat label={t("sessionMetrics.attendance.attendees")} value={attendance.attendees}
        hint={attendance.enrolled === null ? t("sessionMetrics.attendance.enrolledUnknown") : t("sessionMetrics.attendance.enrolled", { count: attendance.enrolled })} />
      <Stat label={t("sessionMetrics.attendance.rate")} value={formatPercent(attendance.rate)} />
      <Stat label={t("sessionMetrics.attendance.peak")} value={attendance.peak_connected ?? empty}
        hint={formatTime(attendance.peak_at) ?? (attendance.peak_connected === null ? t("sessionMetrics.attendance.notRecorded") : undefined)} />
      <Stat label={t("sessionMetrics.attendance.average")}
        value={attendance.average_minutes === null ? empty : t("sessionMetrics.attendance.minutes", { value: attendance.average_minutes })}
        hint={attendance.average_minutes === null ? t("sessionMetrics.attendance.notRecorded") : undefined} />
    </dl>
    {attendance.source === "estimated" && <p className={styles.note}>{t("sessionMetrics.attendance.estimated")}</p>}
  </MetricCard>;
}

export function RatingCard({ rating }: { rating: SessionMetrics["rating"] }) {
  const { t } = useTranslation("instructor");
  return <MetricCard icon={<Star />} title={t("sessionMetrics.rating.title")} labelledBy="metrics-rating">
    <dl className={styles.stats}>
      <Stat label={t("sessionMetrics.rating.average")} value={rating.average === null ? t("sessionMetrics.empty") : `${rating.average.toFixed(1)} / 5`} />
      <Stat label={t("sessionMetrics.rating.responses")} value={rating.count} />
    </dl>
    {rating.count === 0
      ? <p className={styles.note}>{t("sessionMetrics.rating.none")}</p>
      : <ul className={styles.bars} aria-label={t("sessionMetrics.rating.distribution")}>
        {[5, 4, 3, 2, 1].map(score => {
          const votes = rating.distribution[score - 1];
          return <MetricBar key={score} label={t("sessionMetrics.rating.stars", { value: score })}
            value={String(votes)} percent={rating.count ? votes / rating.count * 100 : 0} />;
        })}
      </ul>}
    {rating.comments.length > 0 && <>
      <p className={styles.subTitle}>{t("sessionMetrics.rating.comments")}</p>
      <ul className={styles.list}>
        {rating.comments.map((item, index) => <li key={`${item.date}-${index}`}>
          <span className={styles.quote}>«{item.comment}»</span>
          <span className={styles.count}>{t("sessionMetrics.rating.stars", { value: item.rating })} · {item.date}</span>
        </li>)}
      </ul>
    </>}
    {rating.comments_hidden && <p className={styles.note}>{t("sessionMetrics.rating.commentsHidden")}</p>}
    <p className={styles.note}>{t("sessionMetrics.rating.anonymous")}</p>
  </MetricCard>;
}

export function NotesCard({ notes }: { notes: SessionMetrics["notes"] }) {
  const { t } = useTranslation("instructor");
  return <MetricCard icon={<NotebookPen />} title={t("sessionMetrics.notes.title")} labelledBy="metrics-notes">
    <dl className={styles.stats}>
      <Stat label={t("sessionMetrics.notes.created")} value={notes.created} />
      <Stat label={t("sessionMetrics.notes.participants")} value={notes.participants} />
      <Stat label={t("sessionMetrics.notes.fromSoflia")} value={notes.from_soflia} />
    </dl>
    <p className={styles.note}>{t("sessionMetrics.notes.privacy")}</p>
  </MetricCard>;
}
