"use client";

import { Radio, RefreshCw } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { PanelHero } from "@/features/instructor/workspace/PanelHero";
import { AcademyContent } from "./hybrid-workshops/AcademyContent";
import { LearningRoute } from "./hybrid-workshops/LearningRoute";
import { PublicationPicker } from "./hybrid-workshops/PublicationPicker";
import { ReviewAside } from "./hybrid-workshops/ReviewAside";
import { ReviewOverview } from "./hybrid-workshops/ReviewOverview";
import { SessionTemplates } from "./hybrid-workshops/SessionTemplates";
import { useHybridLabels } from "./hybrid-workshops/useHybridLabels";
import { useHybridWorkshops } from "./hybrid-workshops/useHybridWorkshops";
import styles from "./hybrid-workshops/HybridWorkshops.module.css";

/** Revisión de publicaciones de Architect y programación de sus sesiones en vivo. */
export function HybridPublicationWorkspace({ orgSlug }: { orgSlug: string }) {
  const { t } = useHybridLabels();
  const state = useHybridWorkshops(orgSlug);
  const { list, detail, review, selected, endpoint, error } = state;
  const lessonTitles = new Map(review?.publication.delivery.curriculum.flatMap(module =>
    module.lessons.map(lesson => [lesson.lesson_id, lesson.title] as const)));

  return <section aria-label={t("workspace.hybrid.title", "Talleres híbridos")} className={styles.page}>
    <PanelHero
      icon={Radio} titleId="hybrid-workshops-title"
      eyebrow={t("workspace.hybrid.eyebrow", "Sesiones con plantilla aprobada")}
      title={t("workspace.hybrid.title", "Talleres híbridos")}
      description={t("workspace.hybrid.description", "Revisa las publicaciones aprobadas y programa sus sesiones en Soflia Hub.")}
    />

    {error && <p role="alert" className={cn(styles.message, styles.messageError)}>{error}</p>}
    {list.error && <div role="alert" className={cn(styles.message, styles.messageError)}>
      <p>{list.error.message}</p>
      <button type="button" className={styles.button} disabled={list.isValidating}
        onClick={() => void list.mutate().catch(() => undefined)}>
        <RefreshCw aria-hidden="true" /> {t("hybridReview.retryList", "Reintentar carga de la lista")}
      </button>
    </div>}
    {detail.error && <div role="alert" className={cn(styles.message, styles.messageError)}>
      <p>{detail.error.message}</p>
      <button type="button" className={styles.button} disabled={detail.isValidating}
        onClick={() => void detail.mutate().catch(() => undefined)}>
        <RefreshCw aria-hidden="true" /> {t("hybridReview.retryDetail", "Reintentar carga de la revisión")}
      </button>
    </div>}

    {!list.data && !list.error && <p role="status" className={styles.muted}>{t("hybridWorkspace.loadingList", "Cargando publicaciones…")}</p>}
    {list.data && <PublicationPicker publications={list.data.publications} selected={selected}
      disabled={state.submitting} onSelect={state.select} />}

    {!selected && !!list.data?.publications.length && <p className={cn(styles.message, styles.messageInfo)}>
      {t("hybridWorkspace.choosePublication", "Elige una publicación para revisar su recorrido, contenido y sesiones.")}
    </p>}
    {selected && !review && !detail.error && <p role="status" className={styles.muted}>{t("hybridWorkspace.loadingReview", "Cargando revisión…")}</p>}

    {review && endpoint && <div className={styles.review}>
      <div className={styles.main}>
        <ReviewOverview review={review} />
        <LearningRoute publication={review.publication} lessonTitles={lessonTitles} />
        <AcademyContent lessons={review.publication.lessons} lessonTitles={lessonTitles} />
        <SessionTemplates state={state} orgSlug={orgSlug} />
      </div>
      <ReviewAside state={state} />
    </div>}
  </section>;
}
