"use client";

import glass from "@/core/components/panel/AcademyGlass.module.css";
import { trackGlass } from "@/core/components/panel/AcademyWave";
import { useTranslation } from "react-i18next";
import { BookOpen, CalendarClock, History, LayoutGrid, List, Search, SlidersHorizontal } from "lucide-react";
import { PremiumSelect } from "@/shared/components/premium-form-controls";
import { useInLiveControlPalette } from "./InLiveSurface";
import type { SessionTypeFilter, SessionViewMode } from "./useInLiveFilters";
import styles from "./InLive.module.css";

export type SessionPeriod = "upcoming" | "past";

interface InLiveToolbarProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  period: SessionPeriod;
  onPeriodChange: (period: SessionPeriod) => void;
  courseId: string;
  onCourseChange: (courseId: string) => void;
  courseOptions: Array<{ value: string; label: string }>;
  allCoursesValue: string;
  sessionType: SessionTypeFilter;
  onSessionTypeChange: (type: SessionTypeFilter) => void;
  viewMode: SessionViewMode;
  onViewModeChange: (mode: SessionViewMode) => void;
}

export function InLiveToolbar(props: InLiveToolbarProps) {
  const { t } = useTranslation("instructor");
  const palette = useInLiveControlPalette();
  const periods: Array<{ id: SessionPeriod; label: string; icon: typeof History }> = [
    { id: "upcoming", label: t("inLive.filters.upcoming", "Próximas"), icon: CalendarClock },
    { id: "past", label: t("inLive.filters.past", "Historial"), icon: History },
  ];

  return (
    <section onPointerMove={trackGlass} className={`${styles.controls} ${glass.glint}`} aria-label={t("inLive.filters.label", "Buscar y filtrar sesiones")}>
      <label className={styles.search}>
        <span className="sr-only">{t("inLive.filters.search", "Buscar sesiones")}</span>
        <Search className={styles.searchIcon} aria-hidden="true" />
        <input
          type="search" className={styles.searchInput} value={props.searchTerm}
          placeholder={t("inLive.filters.searchPlaceholder", "Buscar por título, curso o descripción…")}
          onChange={(event) => props.onSearchChange(event.target.value)}
        />
      </label>

      <div className={styles.segmented} role="group" aria-label={t("inLive.filters.period", "Periodo")}>
        {periods.map(({ id, label, icon: Icon }) => (
          <button
            key={id} type="button" className={styles.segment} aria-pressed={props.period === id}
            onClick={() => props.onPeriodChange(id)}
          >
            <Icon aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      <div className={styles.selectSlot}>
        <PremiumSelect
          ariaLabel={t("inLive.filters.course", "Curso")}
          value={props.courseId}
          onChange={props.onCourseChange}
          options={[{ value: props.allCoursesValue, label: t("inLive.filters.allCourses", "Todos los cursos") }, ...props.courseOptions]}
          palette={palette}
          placeholder={t("inLive.filters.course", "Curso")}
          icon={BookOpen}
        />
      </div>

      <div className={styles.selectSlot}>
        <PremiumSelect
          ariaLabel={t("inLive.filters.type", "Tipo")}
          value={props.sessionType}
          onChange={(value) => props.onSessionTypeChange(value as SessionTypeFilter)}
          options={[
            { value: "all", label: t("inLive.filters.allTypes", "Todos los tipos") },
            { value: "meeting", label: t("inLive.card.meeting", "Reunión") },
            { value: "webinar", label: t("inLive.card.webinar", "Webinar") },
          ]}
          palette={palette}
          placeholder={t("inLive.filters.type", "Tipo")}
          icon={SlidersHorizontal}
        />
      </div>

      <div className={styles.viewToggle} role="group" aria-label={t("inLive.filters.viewToggle", "Cambiar vista")}>
        <button
          type="button" className={styles.viewButton} aria-pressed={props.viewMode === "grid"}
          aria-label={t("inLive.filters.gridView", "Vista en cuadrícula")} title={t("inLive.filters.gridView", "Vista en cuadrícula")}
          onClick={() => props.onViewModeChange("grid")}
        >
          <LayoutGrid aria-hidden="true" />
        </button>
        <button
          type="button" className={styles.viewButton} aria-pressed={props.viewMode === "list"}
          aria-label={t("inLive.filters.listView", "Vista en lista")} title={t("inLive.filters.listView", "Vista en lista")}
          onClick={() => props.onViewModeChange("list")}
        >
          <List aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
