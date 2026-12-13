"use client";

import { BookOpenCheck, Building2, Copy, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import type { RerunAudience, RerunOptions } from "../../session-rerun.contract";
import styles from "../SessionManagement.module.css";

interface RerunAudienceChoiceProps {
  options: RerunOptions;
  value: RerunAudience;
  disabled: boolean;
  onChange: (value: RerunAudience) => void;
}

/** Quién entra a la nueva edición; se define antes de enviar los avisos. */
export function RerunAudienceChoice({ options, value, disabled, onChange }: RerunAudienceChoiceProps) {
  const { t } = useTranslation("instructor");
  const people = (count?: number) => count === undefined ? undefined : t("sessionAudience.people", { count, defaultValue: `${count} personas` });
  const custom = options.audience && options.audience.mode !== "course" ? options.audience : null;
  const choices: { value: RerunAudience; icon: LucideIcon; title: string; hint: string; badge?: string }[] = [
    ...(custom ? [{
      value: "copy" as const, icon: Copy,
      title: t("sessionRerun.audience.copy", "Los mismos participantes"),
      hint: custom.mode === "organization"
        ? t("sessionAudience.modes.organization.title", "Toda la organización")
        : t("sessionRerun.audience.copyHint", { users: custom.users, teams: custom.teams, defaultValue: `${custom.users} usuarios y ${custom.teams} equipos de esta sesión` }),
    }] : []),
    {
      value: "organization", icon: Building2, badge: people(options.totals?.organization),
      title: t("sessionAudience.modes.organization.title", "Toda la organización"),
      hint: t("sessionAudience.modes.organization.hint", "Entran todos los miembros activos de la organización."),
    },
    {
      value: "course", icon: BookOpenCheck, badge: people(options.totals?.course),
      title: t("sessionAudience.modes.course.title", "Usuarios con el curso asignado"),
      hint: t("sessionAudience.modes.course.hint", "Entran quienes tienen asignado el curso de esta sesión."),
    },
  ];

  return <fieldset className={styles.block} disabled={disabled}>
    <legend className={styles.sectionLabel}>{t("sessionAudience.modeLegend", "¿Quién puede entrar?")}</legend>
    <div className={styles.modes}>
      {choices.map(choice => <label key={choice.value} className={styles.mode} data-checked={value === choice.value} data-disabled={disabled}>
        <input type="radio" name="rerun-audience" className={styles.modeInput} value={choice.value}
          checked={value === choice.value} onChange={() => onChange(choice.value)} />
        <span className={styles.modeTop}>
          <choice.icon aria-hidden="true" />
          {choice.badge && <span className={styles.pill}>{choice.badge}</span>}
        </span>
        <span className={styles.modeTitle}>{choice.title}</span>
        <span className={styles.hint}>{choice.hint}</span>
      </label>)}
    </div>
    {value === "course" && options.totals?.course === 0 && <p className={cn(styles.message, styles.messageWarning)}>
      {t("sessionAudience.courseEmpty", "Nadie tiene asignado este curso todavía, así que nadie podrá entrar. Elige la organización o selecciona usuarios y equipos.")}
    </p>}
    <p className={styles.hint}>{t("sessionRerun.audience.later", "Podrás ajustar personas y equipos concretos en cada edición antes de que empiece.")}</p>
  </fieldset>;
}
