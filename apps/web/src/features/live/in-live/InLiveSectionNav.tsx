"use client";

import { useTranslation } from "react-i18next";
import { CalendarDays, Radio, UserPlus, type LucideIcon } from "lucide-react";
import styles from "./InLive.module.css";

export type InLiveTab = "sessions" | "instructors";

interface InLiveSectionNavProps {
  tab: InLiveTab;
  onTabChange: (tab: InLiveTab) => void;
  /** Solo administradores habilitan instructores. */
  showInstructors: boolean;
  /** Hay al menos una transmisión activa en la página cargada. */
  broadcasting: boolean;
}

/** Misma barra de sección que "Centro de aprendizaje" del panel de cursos de la organización. */
export function InLiveSectionNav({ tab, onTabChange, showInstructors, broadcasting }: InLiveSectionNavProps) {
  const { t } = useTranslation("instructor");
  const tabs: Array<{ id: InLiveTab; label: string; icon: LucideIcon }> = [
    { id: "sessions", label: t("inLive.nav.sessions", "Sesiones"), icon: CalendarDays },
    ...(showInstructors ? [{ id: "instructors" as const, label: t("inLive.nav.instructors", "Instructores"), icon: UserPlus }] : []),
  ];

  return (
    <nav className={styles.sectionNav} aria-label={t("inLive.nav.label", "Secciones de In Live")}>
      <div className={styles.sectionNavLabel}>
        <span className={styles.sectionNavIcon} data-live={broadcasting} aria-hidden="true"><Radio /></span>
        <span className={styles.sectionNavCopy}>
          <span className={styles.sectionNavEyebrow}>{t("inLive.nav.eyebrow", "Centro en vivo")}</span>
          <strong>{t("inLive.nav.title", "In Live")}</strong>
          <span className={styles.sectionNavDescription}>{t("inLive.nav.description", "Sesiones, historial y accesos")}</span>
        </span>
      </div>
      {tabs.length > 1 && (
        <div className={styles.sectionTabs} role="tablist" aria-label={t("inLive.nav.label", "Secciones de In Live")}>
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id} type="button" role="tab" aria-selected={tab === id} aria-controls={`in-live-panel-${id}`}
              className={styles.sectionTab} onClick={() => onTabChange(id)}
            >
              <span className={styles.sectionTabIcon} aria-hidden="true"><Icon /></span>
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}
    </nav>
  );
}
