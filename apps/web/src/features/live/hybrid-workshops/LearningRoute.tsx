"use client";

import { BookOpen, Route, Radio } from "lucide-react";
import type { HybridPublicationPackage } from "@/lib/course-import/contracts/hybrid-publication-package";
import { useHybridLabels } from "./useHybridLabels";
import styles from "./HybridWorkshops.module.css";

/** Lecciones visibles antes de plegar el resto de un tramo. */
const VISIBLE_LESSONS = 5;

function LessonList({ lessons }: { lessons: { id: string; title: string; review?: boolean }[] }) {
  const { t } = useHybridLabels();
  const render = (items: typeof lessons) => <ul className={styles.lessons}>
    {items.map(lesson => <li key={lesson.id}>
      <span>{lesson.title}</span>
      {lesson.review && <span className={styles.reviewTag}>{t("hybridWorkspace.review", "Repaso")}</span>}
    </li>)}
  </ul>;
  if (lessons.length <= VISIBLE_LESSONS) return render(lessons);
  const rest = lessons.length - VISIBLE_LESSONS;
  return <>
    {render(lessons.slice(0, VISIBLE_LESSONS))}
    <details className={styles.disclosure}>
      <summary>{t("hybridWorkspace.moreLessons", { count: rest, defaultValue: `Ver ${rest} lecciones más` })}</summary>
      <div className={styles.disclosureBody}>{render(lessons.slice(VISIBLE_LESSONS))}</div>
    </details>
  </>;
}

/** Secuencia del taller: tramos de autoestudio en Academy y sesiones en vivo en Hub. */
export function LearningRoute({ publication, lessonTitles }: {
  publication: HybridPublicationPackage; lessonTitles: Map<string, string>;
}) {
  const { t, duration } = useHybridLabels();
  const { route, sessions } = publication.delivery;
  const title = (id: string) => lessonTitles.get(id) ?? id;

  return <section id="hybrid-route" className={styles.card} aria-labelledby="hybrid-route-title">
    <div className={styles.sectionHeader}>
      <span className={styles.sectionIcon} aria-hidden="true"><Route /></span>
      <div>
        <h3 id="hybrid-route-title" className={styles.sectionTitle}>{t("hybridWorkspace.route", "Recorrido")}</h3>
        <p className={styles.sectionHint}>{t("hybridWorkspace.routeHint", "Orden en que el grupo avanza entre Academy y las sesiones en vivo.")}</p>
      </div>
    </div>
    <ol className={styles.route}>
      {route.map((segment, index) => {
        if (segment.kind === "ASYNCHRONOUS") return <li key={segment.segment_id} className={styles.step}>
          <span className={styles.stepNumber} aria-hidden="true">{index + 1}</span>
          <div className={styles.stepBody}>
            <div className={styles.stepHeader}>
              <span className={styles.kindSelf}><BookOpen aria-hidden="true" /> {t("hybridWorkspace.selfPaced", "Autoestudio · Academy")}</span>
              <span className={styles.pill}>{duration(segment.minutes)}</span>
            </div>
            <h4 className={styles.stepTitle}>{segment.title}</h4>
            <LessonList lessons={segment.lesson_ids.map(id => ({ id, title: title(id) }))} />
          </div>
        </li>;
        const session = sessions.find(item => item.session_id === segment.session_id);
        return <li key={segment.session_id} className={styles.step}>
          <span className={styles.stepNumber} data-kind="live" aria-hidden="true">{index + 1}</span>
          <div className={styles.stepBody}>
            <div className={styles.stepHeader}>
              <span className={styles.kindLive}><Radio aria-hidden="true" /> {t("hybridWorkspace.liveSession", "En vivo · Soflia Hub")}</span>
              {session && <span className={styles.pill}>{duration(session.minutes)}</span>}
            </div>
            <h4 className={styles.stepTitle}>{session?.title}</h4>
            {session && <LessonList lessons={session.coverage.map(item => ({ id: item.lesson_id, title: title(item.lesson_id), review: item.review }))} />}
          </div>
        </li>;
      })}
    </ol>
  </section>;
}
