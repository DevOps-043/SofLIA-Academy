"use client";

import { useTranslation } from "react-i18next";
import type { SessionAdministration } from "../../session-administration.contract";
import { formatSessionDate } from "./useSessionAdministration";
import styles from "../SessionManagement.module.css";

/** Bitácora de los últimos cambios administrativos, del más reciente al más antiguo. */
export function AdministrationHistory({ history }: { history: SessionAdministration["history"] }) {
  const { t } = useTranslation("instructor");
  return <section className={styles.block} aria-labelledby="session-administration-history">
    <h3 id="session-administration-history" className={styles.sectionLabel}>{t("sessionAdmin.history")}</h3>
    {!history.length && <p className={styles.hint}>{t("sessionAdmin.noHistory")}</p>}
    {history.length > 0 && <ol className={styles.timeline}>
      {history.map(item => <li key={item.id} className={styles.timelineItem}>
        <span>
          {t(item.action === "reassign" ? "sessionAdmin.reassign" : "sessionAdmin.reschedule")}: {item.action === "reassign"
            ? `${item.previous_instructor_name} → ${item.instructor_name}`
            : `${formatSessionDate(item.previous_starts_at, item.time_zone)} → ${formatSessionDate(item.starts_at, item.time_zone)} · ${item.time_zone}`}
        </span>
        <span className={styles.timelineMeta}>
          {formatSessionDate(item.created_at, item.time_zone)} · {t("sessionAdmin.historyBy", { name: item.actor_name })}
        </span>
      </li>)}
    </ol>}
  </section>;
}
