"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, RotateCcw, Search } from "lucide-react";
import { Pagination } from "@/features/live/Pagination";
import type { LiveCatalog } from "@/features/live/types";
import inLive from "@/features/live/in-live/InLive.module.css";
import { InstructorCourseCard } from "./InstructorCourseCard";
import { PanelHero } from "./PanelHero";
import type { CourseToolView } from "./useInstructorViewCopy";
import { useInstructorViewCopy } from "./useInstructorViewCopy";
import styles from "./Workspace.module.css";

/** Debe coincidir con la página de cursos del catálogo en el servidor. */
const COURSE_PAGE_SIZE = 50;

interface InstructorCourseCollectionProps {
  orgSlug: string;
  view: CourseToolView;
  catalog: LiveCatalog;
  coursePage: number;
  onCoursePageChange: (page: number) => void;
}

/** Lista de cursos de autoría para una herramienta (contenido, estadísticas, mensajes o reseñas). */
export function InstructorCourseCollection({ orgSlug, view, catalog, coursePage, onCoursePageChange }: InstructorCourseCollectionProps) {
  const { t } = useTranslation("instructor");
  const copy = useInstructorViewCopy()[view];
  const [query, setQuery] = useState("");
  const courses = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? catalog.courses.filter((course) => course.title.toLowerCase().includes(term)) : catalog.courses;
  }, [catalog.courses, query]);

  return (
    <div className={inLive.stack}>
      <PanelHero icon={copy.icon} eyebrow={copy.eyebrow} title={copy.title} description={copy.description} titleId="instructor-view-title" />

      {view === "courses" && <p className={styles.sectionSummary}>{t("workspace.courses.hybridVisibility", "¿Falta un curso híbrido? Comprueba el envío desde Architect, la organización y el correo del instructor. Pide al administrador que revise la aprobación y activación en Talleres híbridos.")}</p>}
      <section className={inLive.controls} aria-label={t("workspace.courses.searchLabel", "Buscar cursos")}>
        <label className={inLive.search}>
          <span className="sr-only">{t("workspace.courses.searchLabel", "Buscar cursos")}</span>
          <Search className={inLive.searchIcon} aria-hidden="true" />
          <input
            type="search" className={inLive.searchInput} value={query}
            placeholder={t("workspace.courses.searchPlaceholder", "Buscar por nombre del curso…")}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </section>

      <section className={styles.section} aria-labelledby="instructor-courses">
        <header className={styles.sectionHeader}>
          <div>
            <h2 id="instructor-courses" className={styles.sectionTitle}>{t("workspace.courses.title", "Cursos vinculados")}</h2>
            <p className={styles.sectionSummary} aria-live="polite">
              {t("workspace.courses.summary", { shown: courses.length, total: catalog.courseTotal, defaultValue: "{{shown}} de {{total}} cursos" })}
            </p>
          </div>
        </header>

        {courses.length ? (
          <div className={inLive.grid}>
            {courses.map((course, index) => (
              <InstructorCourseCard
                key={course.id} course={course} index={index}
                href={`/${orgSlug}/instructor/${view}/${course.id}`}
                toolLabel={copy.toolLabel} toolIcon={copy.icon} ctaLabel={copy.ctaLabel}
                caption={t("workspace.courses.caption", "Curso de tu autoría")}
              >
                {view === "courses" && (
                  <div className={styles.courseActions}>
                    <Link href={`/${orgSlug}/instructor/statistics/${course.id}`}>
                      {t("workspace.detail.openLearners", "Alumnos y progreso")}
                    </Link>
                    {catalog.isAdmin && (
                      <Link href={`/${orgSlug}/business-panel/courses/${course.id}`}>
                        {t("workspace.detail.assignHybrid", "Asignar alumnos")}
                      </Link>
                    )}
                  </div>
                )}
              </InstructorCourseCard>
            ))}
          </div>
        ) : (
          <div className={inLive.emptyState}>
            <div className={inLive.emptyContent}>
              <span className={inLive.emptyIcon} aria-hidden="true">{query ? <RotateCcw /> : <BookOpen />}</span>
              <h3>{query ? t("workspace.courses.noResults", "Sin resultados") : t("workspace.courses.empty", "Todavía no tienes cursos vinculados.")}</h3>
              <p>
                {query
                  ? t("workspace.courses.noResultsBody", "Ningún curso de esta página coincide con la búsqueda.")
                  : t("workspace.courses.emptyBody", "Cuando un administrador te asigne la autoría de un curso, aparecerá aquí.")}
              </p>
              {query && (
                <button type="button" className={inLive.primaryAction} onClick={() => setQuery("")}>
                  <RotateCcw aria-hidden="true" /> {t("inLive.empty.clear", "Limpiar filtros")}
                </button>
              )}
            </div>
          </div>
        )}

        <div className={inLive.pagination}>
          <Pagination
            page={coursePage} total={catalog.courseTotal} pageSize={COURSE_PAGE_SIZE}
            onChange={onCoursePageChange} label={t("workspace.courses.pages", "Páginas de cursos")}
          />
        </div>
      </section>
    </div>
  );
}
