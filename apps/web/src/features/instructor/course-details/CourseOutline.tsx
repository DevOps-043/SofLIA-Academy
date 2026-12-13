"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BookMarked, ChevronRight, FileText, Layers, ListChecks, Settings2, type LucideIcon } from "lucide-react";
import { CourseEditForm } from "./CourseEditForm";
import type { CourseContent } from "./types";
import styles from "../workspace/Workspace.module.css";

function OutlineNode({ icon: Icon, title, meta, children }: { icon: LucideIcon; title: string; meta?: string; children: ReactNode }) {
  return (
    <details className={styles.node}>
      <summary>
        <span className={styles.nodeIcon} aria-hidden="true"><Icon /></span>
        <span className={styles.nodeTitle}>{title}</span>
        {meta && <span className={styles.nodeMeta}>{meta}</span>}
        <ChevronRight className={styles.nodeChevron} aria-hidden="true" />
      </summary>
      <div className={styles.nodeBody}>{children}</div>
    </details>
  );
}

/** Información del curso y su temario editable (módulos → lecciones → materiales y actividades). */
export function CourseOutline({ endpoint, content, onSaved }: { endpoint: string; content: CourseContent; onSaved: () => void }) {
  const { t } = useTranslation("instructor");

  return (
    <>
      <section className={styles.card} aria-labelledby="course-info-title">
        <div className={styles.cardHeader}>
          <span className={styles.cardIcon} aria-hidden="true"><Settings2 /></span>
          <div>
            <h2 id="course-info-title" className={styles.cardTitle}>{t("workspace.detail.courseInfo", "Información del curso")}</h2>
            <p className={styles.cardText}>{t("workspace.detail.courseInfoHint", "El título y la descripción se muestran a tus alumnos en el catálogo.")}</p>
          </div>
        </div>
        <CourseEditForm endpoint={endpoint} kind="course" title={content.course.title} description={content.course.description} onSaved={onSaved} />
      </section>

      <section className={styles.section} aria-labelledby="instructor-modules">
        <header className={styles.sectionHeader}>
          <div>
            <h2 id="instructor-modules" className={styles.sectionTitle}>{t("workspace.detail.modules", "Módulos y lecciones")}</h2>
            <p className={styles.sectionSummary}>
              {t("workspace.detail.modulesCount", { count: content.modules.length, defaultValue: "{{count}} módulos" })}
            </p>
          </div>
        </header>
        {!content.modules.length && <p className={styles.message}>{t("workspace.detail.noModules", "Este curso aún no tiene módulos.")}</p>}
        <div className={styles.outline}>
          {content.modules.map((module) => (
            <OutlineNode
              key={module.module_id} icon={Layers} title={module.module_title}
              meta={t("workspace.detail.lessonsCount", { count: module.course_lessons.length, defaultValue: "{{count}} lecciones" })}
            >
              <CourseEditForm endpoint={endpoint} kind="module" id={module.module_id} title={module.module_title} description={module.module_description} onSaved={onSaved} />
              {module.course_lessons.map((lesson) => (
                <OutlineNode key={lesson.lesson_id} icon={BookMarked} title={lesson.lesson_title}>
                  <CourseEditForm
                    endpoint={endpoint} kind="lesson" id={lesson.lesson_id} title={lesson.lesson_title}
                    description={lesson.lesson_description} summary={lesson.summary_content} onSaved={onSaved}
                  />
                  {lesson.lesson_materials.map((material) => (
                    <OutlineNode key={material.material_id} icon={FileText} title={material.material_title} meta={t("workspace.detail.material", "Material")}>
                      <CourseEditForm
                        endpoint={endpoint} kind="material" id={material.material_id} lessonId={lesson.lesson_id}
                        title={material.material_title} description={material.material_description} onSaved={onSaved}
                      />
                    </OutlineNode>
                  ))}
                  {lesson.lesson_activities.map((activity) => (
                    <OutlineNode key={activity.activity_id} icon={ListChecks} title={activity.activity_title} meta={t("workspace.detail.activity", "Actividad")}>
                      <CourseEditForm
                        endpoint={endpoint} kind="activity" id={activity.activity_id} lessonId={lesson.lesson_id}
                        title={activity.activity_title} description={activity.activity_description} onSaved={onSaved}
                      />
                    </OutlineNode>
                  ))}
                </OutlineNode>
              ))}
            </OutlineNode>
          ))}
        </div>
      </section>
    </>
  );
}
