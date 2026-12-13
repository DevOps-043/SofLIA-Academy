"use client";

import { BookOpenText, Bot, ClipboardCheck, FileText, Library, Paperclip, PencilRuler, PlayCircle, type LucideIcon } from "lucide-react";
import type { LessonActivity, PublicationLesson } from "./types";
import { useHybridLabels } from "./useHybridLabels";
import styles from "./HybridWorkshops.module.css";

const ACTIVITY_ICON: Record<LessonActivity["type"], LucideIcon> = {
  reading: BookOpenText, exercise: PencilRuler, quiz: ClipboardCheck, ai_chat: Bot,
};

function LessonCard({ lesson, title }: { lesson: PublicationLesson; title: string }) {
  const { t, activity, video, minutes } = useHybridLabels();
  return <details className={styles.disclosure}>
    <summary>
      <PlayCircle aria-hidden="true" width={16} height={16} />
      <span className={styles.lessonTitle}>{title}</span>
      <span className={styles.summaryMeta}>
        <span className={styles.pill}>{minutes(Math.ceil(lesson.duration_seconds / 60))}</span>
        {lesson.activities.length > 0 && <span className={styles.pill}>
          {t("hybridWorkspace.activitiesCount", { count: lesson.activities.length, defaultValue: `${lesson.activities.length} actividades` })}
        </span>}
      </span>
    </summary>
    <div className={styles.disclosureBody}>
      {lesson.summary && <p className={styles.description}>{lesson.summary}</p>}
      <ul className={styles.itemList}>
        <li><PlayCircle aria-hidden="true" /> {t("hybridWorkspace.videoLabel", "Video")} · {video(lesson.video.provider)}</li>
      </ul>
      {lesson.activities.length > 0 && <>
        <p className={styles.label}>{t("hybridWorkspace.activities", "Actividades")}</p>
        <ul className={styles.itemList} aria-label={t("hybridWorkspace.activities", "Actividades")}>
          {lesson.activities.map(item => {
            const Icon = ACTIVITY_ICON[item.type];
            return <li key={item.id}><Icon aria-hidden="true" /> <span>{item.title}</span> <span className={styles.pill}>{activity(item.type)}</span></li>;
          })}
        </ul>
      </>}
      {lesson.attachments.length > 0 && <>
        <p className={styles.label}>{t("hybridWorkspace.attachments", "Adjuntos")}</p>
        <ul className={styles.itemList} aria-label={t("hybridWorkspace.attachments", "Adjuntos")}>
          {lesson.attachments.map(item => <li key={item.id}><Paperclip aria-hidden="true" /> {item.title}</li>)}
        </ul>
      </>}
    </div>
  </details>;
}

/** Lecciones de autoestudio que se publican en Academy. */
export function AcademyContent({ lessons, lessonTitles }: { lessons: PublicationLesson[]; lessonTitles: Map<string, string> }) {
  const { t } = useHybridLabels();
  return <section id="hybrid-content" className={styles.card} aria-labelledby="hybrid-content-title">
    <div className={styles.sectionHeader}>
      <span className={styles.sectionIcon} aria-hidden="true"><Library /></span>
      <div>
        <h3 id="hybrid-content-title" className={styles.sectionTitle}>{t("hybridWorkspace.content", "Contenido de Academy")}</h3>
        <p className={styles.sectionHint}>{t("hybridWorkspace.contentHint", "Abre una lección para revisar su resumen, video, actividades y adjuntos.")}</p>
      </div>
    </div>
    <div className={styles.lessonGrid}>
      {lessons.map(lesson => <LessonCard key={lesson.lesson_id} lesson={lesson} title={lessonTitles.get(lesson.lesson_id) ?? lesson.lesson_id} />)}
    </div>
    {!lessons.length && <p className={styles.muted}><FileText aria-hidden="true" width={14} height={14} /> {t("hybridWorkspace.noContent", "Esta publicación no incluye lecciones de Academy.")}</p>}
  </section>;
}
