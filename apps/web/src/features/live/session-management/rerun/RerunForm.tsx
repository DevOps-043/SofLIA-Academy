"use client";

import { CalendarPlus, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import { LiveDateTimeField, toLiveDateTimeValue } from "../../components/LiveDateTimeField";
import { CalendarDeliveryPicker, type CalendarChoice } from "../../in-live/new-session/CalendarDeliveryPicker";
import { LIVE_SESSION_TITLE_MAX_LENGTH } from "../../schemas";
import { RERUN_MAX_DATES, type RerunOptions } from "../../session-rerun.contract";
import { RerunAudienceChoice } from "./RerunAudienceChoice";
import type { SessionRerunState } from "./useSessionRerun";
import styles from "../SessionManagement.module.css";

interface RerunFormProps {
  orgSlug: string;
  rerun: SessionRerunState;
  options: RerunOptions;
  calendar: CalendarChoice | undefined;
  onCalendarChange: (choice: CalendarChoice | undefined) => void;
}

/** Datos que se conservan, fechas nuevas, participantes y avisos. */
export function RerunForm({ orgSlug, rerun, options, calendar, onCalendarChange }: RerunFormProps) {
  const { t } = useTranslation("instructor");
  const { source } = options;
  const hybrid = options.kind === "hybrid";
  const filled = rerun.dates.filter(date => date.value).length;
  const now = toLiveDateTimeValue(new Date());

  return <form className={styles.block} onSubmit={event => void rerun.submit(event)}>
    <div className={styles.block}>
      <p className={styles.sectionLabel}>{t("sessionRerun.keeps", "Se conserva")}</p>
      <dl className={styles.facts}>
        <div className={styles.fact}><dt>{t("sessionAdmin.sessionInstructor", "Instructor de la sesión")}</dt><dd>{options.instructorName}</dd></div>
        <div className={styles.fact}><dt>{t("sessionAdmin.duration", "Duración")}</dt><dd>{t("sessionAdmin.minutes", { count: source.duration_minutes, defaultValue: `${source.duration_minutes} min` })}</dd></div>
        <div className={styles.fact}><dt>{t("sessionRerun.format", "Formato")}</dt><dd>{source.session_type === "webinar" ? t("sessionRerun.webinar", "Webinar") : t("sessionRerun.meeting", "Reunión")}</dd></div>
        {hybrid && <div className={styles.fact}><dt>{t("sessionRerun.template", "Plantilla aprobada")}</dt><dd>{source.title}</dd></div>}
      </dl>
      {options.delegated && <p className={cn(styles.message, styles.messageInfo)}>
        {t("sessionRerun.delegated", { name: options.instructorName, defaultValue: `La programas en nombre de ${options.instructorName}, autor del curso: la nueva edición quedará a su cargo.` })}
      </p>}
      <p className={styles.hint}>{hybrid
        ? t("sessionRerun.freshRoomHybrid", "Cada edición abre un aula nueva en Soflia Hub con la preparación aprobada de Architect.")
        : t("sessionRerun.freshRoom", "Cada edición abre un aula nueva en Soflia Hub; los mensajes, grabaciones y materiales de esta sesión no se copian.")}</p>
    </div>

    {options.titleEditable && <label className={styles.field}>{t("sessionRerun.titleLabel", "Título de las nuevas ediciones")}
      <input className={styles.input} required maxLength={LIVE_SESSION_TITLE_MAX_LENGTH} value={rerun.title}
        disabled={rerun.busy} onChange={event => rerun.setTitle(event.target.value)} />
    </label>}

    <fieldset className={styles.block} disabled={rerun.busy}>
      <legend className={styles.sectionLabel}>{t("sessionRerun.datesLegend", { max: RERUN_MAX_DATES, defaultValue: `Fechas (hasta ${RERUN_MAX_DATES})` })}</legend>
      {rerun.dates.map((date, index) => <div key={date.key} className={styles.search}>
        <LiveDateTimeField required={index === 0} value={date.value} min={now}
          aria-label={t("sessionRerun.dateLabel", { number: index + 1, defaultValue: `Fecha y hora ${index + 1}` })}
          onChange={value => rerun.changeDate(date.key, value)} />
        {rerun.dates.length > 1 && <button type="button" className={styles.iconButton} onClick={() => rerun.removeDate(date.key)}
          aria-label={t("sessionRerun.removeDate", { number: index + 1, defaultValue: `Quitar fecha ${index + 1}` })}><Trash2 aria-hidden="true" /></button>}
      </div>)}
      {rerun.canAddDate && <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={rerun.addDate}><Plus aria-hidden="true" /> {t("sessionRerun.addDate", "Añadir otra fecha")}</button>
      </div>}
    </fieldset>

    <RerunAudienceChoice options={options} value={rerun.audience} disabled={rerun.busy} onChange={rerun.setAudience} />

    <div className={styles.block}>
      <p className={styles.sectionLabel}>{t("sessionRerun.delivery", "Avisos")}</p>
      {options.delegated
        ? <p className={styles.hint}>{t("sessionRerun.deliveryDelegated", "Los participantes recibirán la notificación en SofLIA. Las invitaciones de calendario solo las envía el instructor desde su propia cuenta.")}</p>
        : <>
          <p className={styles.hint}>{t("inLive.form.deliveryHint", "Los alumnos siempre reciben la notificación en SofLIA. Conecta un calendario para enviarles además una invitación con recordatorio.")}</p>
          <CalendarDeliveryPicker orgSlug={orgSlug} busy={rerun.busy} value={calendar} onChange={onCalendarChange} />
        </>}
    </div>

    {rerun.failure && <p role="alert" className={cn(styles.message, styles.messageError)}>{rerun.failure}</p>}
    <div className={styles.actions}>
      <button type="submit" className={cn(styles.button, styles.buttonPrimary)} disabled={rerun.busy || !filled}>
        <CalendarPlus aria-hidden="true" />
        {rerun.busy
          ? t("sessionRerun.submitting", "Programando…")
          : t("sessionRerun.submit", { count: Math.max(filled, 1), defaultValue: filled > 1 ? `Programar ${filled} fechas` : "Programar nueva fecha" })}
      </button>
    </div>
  </form>;
}
