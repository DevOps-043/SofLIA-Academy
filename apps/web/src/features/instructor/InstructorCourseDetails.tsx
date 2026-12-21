"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { ArrowLeft, CalendarCheck, CheckCircle2, Star, TrendingUp, Users } from "lucide-react";
import { courseSchedulingGuideSchema } from "@/features/live/scheduling-guide.contract";
import { liveFetch } from "@/features/live/client";
import { Pagination } from "@/features/live/Pagination";
import inLive from "@/features/live/in-live/InLive.module.css";
import { PanelHero, PanelStats } from "./workspace/PanelHero";
import { useInstructorViewCopy } from "./workspace/useInstructorViewCopy";
import { CourseOutline } from "./course-details/CourseOutline";
import { CourseLearners } from "./course-details/CourseLearners";
import { CourseReviews } from "./course-details/CourseReviews";
import { CourseMessageForm } from "./course-details/CourseMessageForm";
import {
  COURSE_DETAIL_PAGE_SIZE, type CourseContent, type CourseDetailsView, type CourseLearners as Learners, type CourseReviews as Reviews,
} from "./course-details/types";
import workspace from "./workspace/Workspace.module.css";

function average(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

/** Herramienta de un curso: contenido, estadísticas, mensajes o reseñas. */
export function InstructorCourseDetails({ orgSlug, courseId, view }: { orgSlug: string; courseId: string; view: CourseDetailsView }) {
  const { t } = useTranslation("instructor");
  const copy = useInstructorViewCopy()[view];
  const [page, setPage] = useState(0);
  const endpoint = `/api/${orgSlug}/instructor/courses/${courseId}`;
  const { data: guide, error: guideError, mutate: retryGuide } = useSWR(view === "courses" || view === "statistics" ? `${endpoint}/scheduling` : null,
    async (url: string) => courseSchedulingGuideSchema.parse(await liveFetch(url)), { shouldRetryOnError: false });
  const hybrid = !guideError && guide?.kind === "hybrid" && guide.courseId === courseId ? guide : null;
  const query = view === "courses" ? "content" : view === "messages" ? "recipients" : view;
  const { data, error, mutate } = useSWR<CourseContent | Learners | Reviews>(`${endpoint}?view=${query}&page=${page}`, liveFetch, {
    keepPreviousData: true,
  });
  const refresh = () => { void mutate(); };
  const course = data?.course as ({ title: string; thumbnail_url?: string | null } | undefined);

  return (
    <div className={inLive.stack}>
      <PanelHero
        icon={copy.icon} titleId="instructor-course-title" eyebrow={copy.title}
        title={course?.title ?? copy.title} description={copy.description} imageUrl={course?.thumbnail_url}
      >
        <Link className={workspace.heroLink} href={`/${orgSlug}/instructor/${view}`}>
          <ArrowLeft aria-hidden="true" /> {t("workspace.detail.back", { section: copy.title, defaultValue: "Volver a {{section}}" })}
        </Link>
        {view !== "statistics" && <Link className={workspace.heroLink} href={`/${orgSlug}/instructor/statistics/${courseId}`}>{t("workspace.detail.openLearners", "Alumnos y progreso")}</Link>}
        {view !== "messages" && <Link className={workspace.heroLink} href={`/${orgSlug}/instructor/messages/${courseId}`}>{t("workspace.detail.contact", "Enviar mensajes")}</Link>}
        {hybrid?.enabled && hybrid.publicationId && <Link className={workspace.heroLink}
          href={`/${orgSlug}/instructor/hybrid?publication=${hybrid.publicationId}`}>
          {t("workspace.detail.manageHybrid", "Gestionar taller híbrido")}
        </Link>}
        {hybrid?.isAdmin && <Link className={workspace.heroLink} href={`/${orgSlug}/business-panel/courses/${courseId}`}>
          {t("workspace.detail.assignHybrid", "Asignar alumnos")}
        </Link>}
      </PanelHero>
      {guideError && (
        <div className={inLive.banner} role="alert">
          {t("workspace.detail.guideError", "No se pudieron consultar las opciones del taller y de asignación.")}
          <button type="button" className={inLive.bannerAction} onClick={() => void retryGuide()}>{t("inLive.retry", "Reintentar")}</button>
        </div>
      )}
      {(hybrid || (view === "statistics" && !guideError && guide?.kind === "standard")) && !hybrid?.isAdmin && (
        <p className={workspace.sectionSummary}>{t("workspace.detail.requestEnrollment", "Para agregar alumnos, pide al administrador de tu organización que asigne este curso desde el panel empresarial de Academy.")}</p>
      )}
      {hybrid && (!hybrid.enabled || !hybrid.publicationId) && (
        <p className={workspace.sectionSummary}>{t("workspace.detail.checkWorkshop", "La gestión del taller aún no está disponible. Pide al administrador que revise la activación en Talleres híbridos.")}</p>
      )}

      {error && (
        <div className={inLive.banner} role="alert">
          <span>{error.message}</span>
          <button type="button" className={inLive.bannerAction} onClick={refresh}>{t("inLive.retry", "Reintentar")}</button>
        </div>
      )}
      {!data && !error && (
        <div className={inLive.stack} role="status" aria-label={t("workspace.detail.loading", "Cargando curso…")}>
          <div className={`${inLive.skeleton} ${inLive.skeletonBar}`} />
          <div className={`${inLive.skeleton} ${inLive.skeletonCard}`} />
        </div>
      )}

      {data && "modules" in data && <CourseOutline endpoint={endpoint} content={data} onSaved={refresh} />}

      {data && "learners" in data && (
        <>
          {view === "statistics" && (
            <PanelStats
              items={[
                { icon: Users, label: t("workspace.detail.statsLearners", "Alumnos asignados"), value: data.total },
                {
                  icon: TrendingUp, label: t("workspace.detail.statsProgress", "Avance promedio (página)"),
                  value: `${Math.round(average(data.learners.map((learner) => learner.completion_percentage ?? 0)))}%`,
                },
                { icon: CheckCircle2, label: t("workspace.detail.statsCompleted", "Completaron (página)"), value: data.learners.filter((learner) => learner.completed_at).length },
                {
                  icon: CalendarCheck, label: t("workspace.detail.statsSessions", "Asistencias a sesiones (página)"),
                  value: data.learners.reduce((sum, learner) => sum + (learner.metrics?.sessions_attended ?? 0), 0),
                },
              ]}
            />
          )}
          {view === "messages" ? <CourseMessageForm endpoint={endpoint} learners={data.learners} /> : <CourseLearners learners={data.learners} />}
          <div className={inLive.pagination}>
            <Pagination page={page} total={data.total} pageSize={COURSE_DETAIL_PAGE_SIZE} onChange={setPage} label={t("workspace.detail.learnerPages", "Páginas de alumnos")} />
          </div>
        </>
      )}

      {data && "reviews" in data && (
        <>
          <PanelStats
            items={[
              { icon: Star, label: t("workspace.detail.statsReviews", "Reseñas publicadas"), value: data.total },
              { icon: TrendingUp, label: t("workspace.detail.statsRating", "Valoración promedio (página)"), value: average(data.reviews.map((review) => review.rating)).toFixed(1) },
            ]}
          />
          <CourseReviews reviews={data.reviews} />
          <div className={inLive.pagination}>
            <Pagination page={page} total={data.total} pageSize={COURSE_DETAIL_PAGE_SIZE} onChange={setPage} label={t("workspace.detail.reviewPages", "Páginas de reseñas")} />
          </div>
        </>
      )}
    </div>
  );
}
