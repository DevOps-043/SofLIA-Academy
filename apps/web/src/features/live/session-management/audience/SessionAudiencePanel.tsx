"use client";

import { Save, Undo2, UsersRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import { AudienceMembersList } from "./AudienceMembersList";
import { AudienceModePicker } from "./AudienceModePicker";
import { AudiencePicker } from "./AudiencePicker";
import { useSessionAudience } from "./useSessionAudience";
import styles from "../SessionManagement.module.css";

/** Quién puede ingresar a la sesión: lo gestiona el instructor asignado o un administrador. */
export function SessionAudiencePanel({ endpoint }: { endpoint: string }) {
  const { t } = useTranslation("instructor");
  const audience = useSessionAudience(endpoint);
  const { current, saved, canEdit, dirty, saving, notice, failure, directory, members } = audience;
  const courseHasNobody = current?.mode === "course" && members.data?.course_total === 0;

  return <section className={styles.panel} aria-labelledby="session-audience-title">
    <header className={styles.header}>
      <span className={styles.icon} aria-hidden="true"><UsersRound /></span>
      <div className={styles.headerCopy}>
        <h2 id="session-audience-title" className={styles.title}>{t("sessionAudience.title")}</h2>
        <p className={styles.subtitle}>{t("sessionAudience.subtitle")}</p>
      </div>
    </header>

    {directory.error && <div role="alert" className={cn(styles.message, styles.messageError)}>
      {directory.error.message}{" "}
      <button type="button" className={styles.button} onClick={() => void directory.mutate()}>{t("sessionAudience.retry")}</button>
    </div>}
    {!current && !directory.error && <p role="status" className={styles.hint}>{t("sessionAudience.loading")}</p>}

    {current && <>
      {saved?.closed && <p className={cn(styles.message, styles.messageInfo)}>{t("sessionAudience.closed")}</p>}
      <AudienceModePicker value={current.mode} disabled={!canEdit} onChange={audience.setMode}
        courseTotal={members.data?.course_total} organizationTotal={members.data?.organization_total}
        selectedCount={current.users.length + current.teams.length} />
      {courseHasNobody && <p className={cn(styles.message, styles.messageWarning)}>{t("sessionAudience.courseEmpty")}</p>}
      {current.mode === "selected" && <AudiencePicker audience={audience} />}

      {failure && <p role="alert" className={cn(styles.message, styles.messageError)}>{failure}</p>}
      {notice && <p role="status" className={cn(styles.message, styles.messageSuccess)}>{notice}</p>}

      {!saved?.closed && <div className={styles.footer}>
        <p className={styles.hint}>{dirty ? t("sessionAudience.unsaved") : ""}</p>
        <div className={styles.actions}>
          {dirty && <button type="button" className={styles.button} disabled={saving} onClick={audience.discard}>
            <Undo2 aria-hidden="true" /> {t("sessionAudience.discard")}
          </button>}
          <button type="button" className={cn(styles.button, styles.buttonPrimary)} disabled={!canEdit || !dirty}
            onClick={() => void audience.save()}>
            <Save aria-hidden="true" /> {saving ? t("sessionAudience.saving") : t("sessionAudience.save")}
          </button>
        </div>
      </div>}
    </>}

    <hr className={styles.divider} />
    <AudienceMembersList audience={audience} />
  </section>;
}
