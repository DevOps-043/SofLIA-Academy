"use client";

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Globe2, Plus, X } from "lucide-react";
import { LiveDateTimeField, toLiveDateTimeValue } from "../../components/LiveDateTimeField";
import { LIVE_SESSION_MAX_DURATION_MINUTES, LIVE_SESSION_MIN_DURATION_MINUTES } from "../../schemas";
import styles from "./NewSession.module.css";

/** Límite de fechas por envío, igual que el formulario anterior. */
export const MAX_SESSION_DATES = 12;
export const DURATION_PRESETS = [30, 45, 60, 90, 120] as const;

interface SessionScheduleFieldsProps {
  dateIds: number[];
  busy: boolean;
  /** Texto del campo: permite vaciarlo mientras se escribe. */
  duration: string;
  onAddDate: () => void;
  onRemoveDate: (id: number) => void;
  onDurationChange: (minutes: string) => void;
}

export function SessionScheduleFields({
  dateIds, busy, duration, onAddDate, onRemoveDate, onDurationChange,
}: SessionScheduleFieldsProps) {
  const { t } = useTranslation("instructor");
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const fieldId = useId();
  const now = toLiveDateTimeValue(new Date());

  return (
    <>
      <div className={styles.dates}>
        {dateIds.map((id, index) => (
          <div key={id} className={styles.dateRow}>
            <div className={styles.field}>
              <label htmlFor={`${fieldId}-${id}`}>
                {index === 0
                  ? t("inLive.form.date", "Fecha y hora local")
                  : t("inLive.form.dateN", { n: index + 1, defaultValue: "Fecha y hora local {{n}}" })}
              </label>
              {/* No controlado: el formulario lee todas las fechas con FormData.getAll("starts"). */}
              <LiveDateTimeField id={`${fieldId}-${id}`} name="starts" required disabled={busy} min={now} />
            </div>
            {index > 0 && (
              <button
                type="button" className={styles.iconButton} disabled={busy}
                aria-label={t("inLive.form.removeDate", { n: index + 1, defaultValue: "Quitar fecha {{n}}" })}
                onClick={() => onRemoveDate(id)}
              >
                <X aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
        <button type="button" className={styles.ghostButton} disabled={busy || dateIds.length >= MAX_SESSION_DATES} onClick={onAddDate}>
          <Plus aria-hidden="true" /> {t("inLive.form.addDate", "Añadir fecha")}
        </button>
        <p className={styles.timezone}>
          <Globe2 aria-hidden="true" />
          {t("inLive.form.timezone", { zone: timeZone, defaultValue: "Horarios en tu zona local: {{zone}}" })}
        </p>
      </div>

      <div className={styles.durationRow}>
        <label className={styles.field}>
          {t("inLive.form.duration", "Duración en minutos")}
          <input
            name="duration" type="number" className={styles.input} required disabled={busy}
            min={LIVE_SESSION_MIN_DURATION_MINUTES} max={LIVE_SESSION_MAX_DURATION_MINUTES} value={duration}
            onChange={(event) => onDurationChange(event.target.value)}
          />
        </label>
        <div className={styles.presets} role="group" aria-label={t("inLive.form.durationPresets", "Duraciones sugeridas")}>
          {DURATION_PRESETS.map((minutes) => (
            <button
              key={minutes} type="button" className={styles.preset} aria-pressed={duration === String(minutes)}
              disabled={busy} onClick={() => onDurationChange(String(minutes))}
            >
              {t("inLive.card.minutes", { count: minutes, defaultValue: "{{count}} min" })}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
