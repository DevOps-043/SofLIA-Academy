"use client";

import { useTranslation } from "react-i18next";
import { Check, Presentation, Users } from "lucide-react";
import styles from "./NewSession.module.css";

export type SessionKind = "meeting" | "webinar";

export function SessionTypePicker({ value, onChange }: { value: SessionKind; onChange: (kind: SessionKind) => void }) {
  const { t } = useTranslation("instructor");
  const options = [
    {
      kind: "meeting" as const, icon: Users,
      label: t("inLive.form.meeting", "Reunión"),
      hint: t("inLive.form.meetingHint", "Conversación interactiva: los alumnos pueden activar cámara y micrófono."),
    },
    {
      kind: "webinar" as const, icon: Presentation,
      label: t("inLive.form.webinar", "Webinar"),
      hint: t("inLive.form.webinarHint", "Transmisión para audiencias grandes. Se graba automáticamente."),
    },
  ];

  return (
    <div className={styles.typeGrid} role="radiogroup" aria-label={t("inLive.form.type", "Tipo de sesión")}>
      {options.map(({ kind, icon: Icon, label, hint }) => (
        <label key={kind} className={`${styles.choice} ${styles.typeChoice}`}>
          <input type="radio" name="session_type" value={kind} checked={value === kind} onChange={() => onChange(kind)} />
          <span className={styles.typeIcon} aria-hidden="true"><Icon /></span>
          <span className={styles.typeCopy}>
            <strong>{label}</strong>
            <span>{hint}</span>
          </span>
          <span className={styles.check} aria-hidden="true"><Check /></span>
        </label>
      ))}
    </div>
  );
}
