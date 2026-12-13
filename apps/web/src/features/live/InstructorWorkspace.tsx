"use client";

import { useTranslation } from "react-i18next";
import { useInstructorWorkspace } from "./useInstructorWorkspace";
import { InstructorInLivePage } from "./in-live/InstructorInLivePage";
import { InstructorHome } from "@/features/instructor/workspace/InstructorHome";
import { InstructorCourseCollection } from "@/features/instructor/workspace/InstructorCourseCollection";
import type { CourseToolView } from "@/features/instructor/workspace/useInstructorViewCopy";
import inLive from "./in-live/InLive.module.css";

export type InstructorView = "dashboard" | "in-live" | CourseToolView;

export function InstructorWorkspace({ orgSlug, view = "dashboard" }: { orgSlug: string; view?: InstructorView }) {
  if (view === "in-live") return <InstructorInLivePage orgSlug={orgSlug} />;
  return <InstructorHomeWorkspace orgSlug={orgSlug} view={view} />;
}

function InstructorHomeWorkspace({ orgSlug, view }: { orgSlug: string; view: Exclude<InstructorView, "in-live"> }) {
  const { t } = useTranslation("instructor");
  const { data, loadError, coursePage, setCoursePage, reload } = useInstructorWorkspace(orgSlug, false);

  if (loadError && !data) {
    return (
      <div className={inLive.banner} role="alert">
        <span>{loadError.message}</span>
        <button type="button" className={inLive.bannerAction} onClick={() => void reload()}>{t("inLive.retry", "Reintentar")}</button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className={inLive.stack} role="status" aria-label={t("workspace.loading", "Cargando tu espacio…")}>
        <div className={`${inLive.skeleton} ${inLive.skeletonHero}`} />
        <div className={`${inLive.skeleton} ${inLive.skeletonBar}`} />
        <div className={inLive.grid}>
          {Array.from({ length: 4 }, (_, index) => <div key={index} className={`${inLive.skeleton} ${inLive.skeletonCard}`} />)}
        </div>
      </div>
    );
  }
  if (view === "dashboard") return <InstructorHome orgSlug={orgSlug} catalog={data} />;
  return <InstructorCourseCollection orgSlug={orgSlug} view={view} catalog={data} coursePage={coursePage} onCoursePageChange={setCoursePage} />;
}
