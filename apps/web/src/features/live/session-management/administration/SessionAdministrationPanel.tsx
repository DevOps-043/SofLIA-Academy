"use client";

import { RefreshCw, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import { AdministrationForms } from "./AdministrationForms";
import { AdministrationHistory } from "./AdministrationHistory";
import { formatSessionDate, useSessionAdministration } from "./useSessionAdministration";
import styles from "../SessionManagement.module.css";

/** Edición administrativa de la sesión: instructor, horario e historial auditado. */
export function SessionAdministrationPanel({ endpoint, onSaved }: { endpoint: string; onSaved: () => Promise<unknown> }) {
  const { t } = useTranslation("instructor");
  const admin = useSessionAdministration(endpoint, onSaved);
  const { data, error, busy, failure, notice, pending, zone } = admin;

  return <section className={styles.panel} aria-labelledby="session-administration">
    <header className={styles.header}>
      <span className={styles.icon} aria-hidden="true"><Settings2 /></span>
      <div className={styles.headerCopy}>
        <h2 id="session-administration" className={styles.title}>{t("sessionAdmin.title")}</h2>
        <p className={styles.subtitle}>{t("sessionAdmin.subtitle")}</p>
      </div>
      <button type="button" className={cn(styles.iconButton, admin.isValidating && styles.spinning)} disabled={busy}
        onClick={() => void admin.reload()} aria-label={t("sessionAdmin.reload")} title={t("sessionAdmin.reload")}>
        <RefreshCw aria-hidden="true" />
      </button>
    </header>

    {(error || failure) && <p role="alert" className={cn(styles.message, styles.messageError)}>{failure || error?.message}</p>}
    {notice && <p role="status" className={cn(styles.message, styles.messageSuccess)}>{notice}</p>}
    {!data && !error && <p role="status" className={styles.hint}>{t("sessionAdmin.loading")}</p>}

    {data && <>
      <div className={styles.block}>
        <p className={styles.sectionLabel}>{t("sessionAdmin.current")}</p>
        <dl className={styles.facts}>
          <div className={styles.fact}><dt>{t("sessionAdmin.sessionInstructor")}</dt><dd>{data.session_instructor_name}</dd></div>
          <div className={styles.fact}><dt>{t("sessionAdmin.courseInstructor")}</dt><dd>{data.course_instructor_name}</dd></div>
          <div className={styles.fact}><dt>{t("sessionAdmin.currentTime")}</dt><dd>{formatSessionDate(data.starts_at, zone)} · {zone}</dd></div>
          <div className={styles.fact}><dt>{t("sessionAdmin.duration")}</dt><dd>{t("sessionAdmin.minutes", { count: data.duration_minutes })}</dd></div>
        </dl>
        <p className={styles.hint}>{t("sessionAdmin.independent")}</p>
      </div>

      {data.blocked_reason
        ? <p role="status" className={cn(styles.message, styles.messageWarning)}>{t(`sessionAdmin.blocked.${data.blocked_reason}`)}</p>
        : <AdministrationForms admin={admin} />}

      {pending && <div role="group" aria-label={t("sessionAdmin.confirmation")} className={styles.confirm}>
        <p className={styles.change}>
          {t(pending.action === "reassign" ? "sessionAdmin.reassign" : "sessionAdmin.reschedule")}: {pending.before} → {pending.after}{pending.action === "reschedule" ? ` · ${pending.time_zone}` : ""}
        </p>
        <p className={styles.hint}>{t("sessionAdmin.preserved")}</p>
        <div className={styles.actions}>
          <button type="button" className={cn(styles.button, styles.buttonPrimary)} disabled={busy} onClick={() => void admin.confirm()}>
            {t(busy ? "sessionAdmin.saving" : "sessionAdmin.confirm")}
          </button>
          <button type="button" className={styles.button} disabled={busy} onClick={admin.cancelPending}>{t("sessionAdmin.cancel")}</button>
        </div>
      </div>}

      <hr className={styles.divider} />
      <AdministrationHistory history={data.history} />
    </>}
  </section>;
}
