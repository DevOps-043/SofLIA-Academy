"use client";

import { useTranslation } from "react-i18next";
import { Users } from "lucide-react";
import { liveDate } from "@/features/live/client";
import inLive from "@/features/live/in-live/InLive.module.css";
import { learnerInitials, learnerName, type CourseLearner } from "./types";
import styles from "../workspace/Workspace.module.css";

/** Avance de cada alumno con barra de progreso, como las tarjetas de curso. */
export function CourseLearners({ learners }: { learners: CourseLearner[] }) {
  const { t } = useTranslation("instructor");

  return (
    <section className={styles.section} aria-labelledby="instructor-learners">
      <header className={styles.sectionHeader}>
        <h2 id="instructor-learners" className={styles.sectionTitle}>{t("workspace.detail.learners", "Progreso de los alumnos")}</h2>
      </header>
      {learners.length ? (
        <ul className={styles.people}>
          {learners.map((learner, index) => {
            const name = learnerName(learner);
            const progress = Math.round(learner.completion_percentage ?? 0);
            const metrics = learner.metrics;
            return (
              <li key={learner.id} className={styles.person} style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}>
                <span className={styles.avatar} aria-hidden="true">{learnerInitials(name)}</span>
                <div className={styles.personCopy}>
                  <strong>{name}</strong>
                  {metrics && (
                    <span>
                      {t("workspace.detail.learnerMetrics", {
                        lessons: metrics.lessons_completed, activities: metrics.activities_completed,
                        minutes: metrics.minutes_spent, sessions: metrics.sessions_attended,
                        defaultValue: "{{lessons}} lecciones · {{activities}} actividades · {{minutes}} min · {{sessions}} sesiones",
                      })}
                    </span>
                  )}
                  {learner.completed_at ? (
                    <span>{t("workspace.detail.completedOn", { date: liveDate(learner.completed_at), defaultValue: "Completado el {{date}}" })}</span>
                  ) : metrics?.last_accessed_at && (
                    <span>{t("workspace.detail.lastAccess", { date: liveDate(metrics.last_accessed_at), defaultValue: "Último acceso el {{date}}" })}</span>
                  )}
                </div>
                <div className={styles.progress}>
                  <div className={styles.progressMeta}>
                    <span>{t("workspace.detail.progress", "Progreso")}</span>
                    <strong>{progress}%</strong>
                  </div>
                  <div className={styles.track} aria-hidden="true"><div className={styles.bar} style={{ width: `${progress}%` }} /></div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={inLive.emptyState}>
          <div className={inLive.emptyContent}>
            <span className={inLive.emptyIcon} aria-hidden="true"><Users /></span>
            <h3>{t("workspace.detail.noLearners", "Aún no hay alumnos asignados.")}</h3>
          </div>
        </div>
      )}
    </section>
  );
}
