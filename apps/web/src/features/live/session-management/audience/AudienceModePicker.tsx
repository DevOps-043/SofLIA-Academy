"use client";

import { BookOpenCheck, Building2, UserRoundCheck, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AudienceMode } from "../../session-audience.contract";
import styles from "../SessionManagement.module.css";

const MODES: { value: AudienceMode; icon: LucideIcon }[] = [
  { value: "course", icon: BookOpenCheck },
  { value: "organization", icon: Building2 },
  { value: "selected", icon: UserRoundCheck },
];

interface AudienceModePickerProps {
  value: AudienceMode;
  disabled: boolean;
  onChange: (mode: AudienceMode) => void;
  /** Personas que entrarían con cada modo; undefined mientras se consulta. */
  courseTotal?: number;
  organizationTotal?: number;
  selectedCount: number;
}

export function AudienceModePicker({ value, disabled, onChange, courseTotal, organizationTotal, selectedCount }: AudienceModePickerProps) {
  const { t } = useTranslation("instructor");
  const badges: Record<AudienceMode, string | undefined> = {
    course: courseTotal === undefined ? undefined : t("sessionAudience.people", { count: courseTotal }),
    organization: organizationTotal === undefined ? undefined : t("sessionAudience.people", { count: organizationTotal }),
    selected: value === "selected" ? t("sessionAudience.selections", { count: selectedCount }) : undefined,
  };

  return <fieldset className={styles.modes} disabled={disabled}>
    <legend className={styles.sectionLabel}>{t("sessionAudience.modeLegend")}</legend>
    {MODES.map(({ value: mode, icon: Icon }) => <label key={mode} className={styles.mode}
      data-checked={value === mode} data-disabled={disabled}>
      <input type="radio" name="session-audience-mode" className={styles.modeInput} value={mode}
        checked={value === mode} onChange={() => onChange(mode)} />
      <span className={styles.modeTop}>
        <Icon aria-hidden="true" />
        {badges[mode] && <span className={styles.pill}>{badges[mode]}</span>}
      </span>
      <span className={styles.modeTitle}>{t(`sessionAudience.modes.${mode}.title`)}</span>
      <span className={styles.hint}>{t(`sessionAudience.modes.${mode}.hint`)}</span>
    </label>)}
  </fieldset>;
}
