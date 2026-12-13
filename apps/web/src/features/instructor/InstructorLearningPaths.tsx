"use client";

import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { AlertCircle, BookOpen, CheckCircle2, Plus, Route, X } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { PremiumSelect } from "@/shared/components/premium-form-controls";
import { Pagination } from "@/features/live/Pagination";
import { useInstructorWorkspace } from "@/features/live/useInstructorWorkspace";
import { liveFetch } from "@/features/live/client";
import { useInLiveControlPalette } from "@/features/live/in-live/InLiveSurface";
import type { LiveCourse } from "@/features/live/types";
import inLive from "@/features/live/in-live/InLive.module.css";
import { PanelHero } from "./workspace/PanelHero";
import styles from "./workspace/Workspace.module.css";

interface LearningPath {
  id: string;
  title: string;
  description: string | null;
  learning_path_items: { position: number; courses: { title: string } | null }[];
}

/** Límites del servidor: 20 rutas por página, 50 cursos por página y por ruta. */
const PATH_PAGE_SIZE = 20;
const COURSE_PAGE_SIZE = 50;
const MAX_COURSES_PER_PATH = 50;

export function InstructorLearningPaths({ orgSlug }: { orgSlug: string }) {
  const { t } = useTranslation("instructor");
  const palette = useInLiveControlPalette();
  const endpoint = `/api/${orgSlug}/instructor/learning-paths`;
  const [page, setPage] = useState(0);
  const { data, error, mutate } = useSWR<{ paths: LearningPath[]; total: number }>(
    `${endpoint}?page=${page}`, liveFetch, { keepPreviousData: true },
  );
  const catalog = useInstructorWorkspace(orgSlug, false);
  const [courseId, setCourseId] = useState("");
  const [selected, setSelected] = useState<LiveCourse[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");
  const request = useRef<{ key: string; id: string }>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const body = {
      title: values.get("title"), description: values.get("description"), courses: selected.map((course) => course.id),
    };
    const key = JSON.stringify(body);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setFormError("");
    setNotice("");
    try {
      await liveFetch(endpoint, { id: request.current.id, ...body });
      request.current = undefined;
      form.reset();
      setSelected([]);
      setPage(0);
      setNotice(t("workspace.paths.created", "Ruta de aprendizaje creada."));
      void mutate();
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : t("workspace.paths.failed", "No se pudo crear la ruta."));
    } finally {
      setBusy(false);
    }
  }

  const available = catalog.data?.courses.filter((course) => !selected.some((item) => item.id === course.id)) ?? [];

  function addCourse() {
    const course = available.find((item) => item.id === courseId);
    if (course) setSelected((current) => [...current, course]);
    setCourseId("");
  }


  return (
    <div className={inLive.stack}>
      <PanelHero
        icon={Route} titleId="instructor-paths-title"
        eyebrow={t("workspace.paths.eyebrow", "Recorridos de aprendizaje")}
        title={t("workspace.paths.title", "Rutas de aprendizaje")}
        description={t("workspace.paths.description", "Organiza tus cursos en el orden en que se deben tomar.")}
      />

      <div className={styles.split}>
        <section className={styles.section} aria-label={t("workspace.paths.mine", "Mis rutas")}>
          <header className={styles.sectionHeader}>
            <div>
              <h2 className={styles.sectionTitle}>{t("workspace.paths.mine", "Mis rutas")}</h2>
              {data && <p className={styles.sectionSummary}>{t("workspace.paths.count", { count: data.total, defaultValue: "{{count}} rutas" })}</p>}
            </div>
          </header>
          {error && <p role="alert" className={cn(styles.message, styles.messageError)}><AlertCircle aria-hidden="true" /> {error.message}</p>}
          {!data && !error && <div className={`${inLive.skeleton} ${inLive.skeletonCard}`} role="status" aria-label={t("workspace.paths.loading", "Cargando rutas…")} />}
          {data?.paths.length === 0 && (
            <div className={inLive.emptyState}>
              <div className={inLive.emptyContent}>
                <span className={inLive.emptyIcon} aria-hidden="true"><Route /></span>
                <h3>{t("workspace.paths.empty", "Todavía no has creado una ruta.")}</h3>
                <p>{t("workspace.paths.emptyBody", "Agrupa tus cursos en un orden recomendado con el formulario de esta página.")}</p>
              </div>
            </div>
          )}
          {data?.paths.map((path) => (
            <article key={path.id} className={styles.card}>
              <div className={styles.cardHeader}>
                <span className={styles.cardIcon} aria-hidden="true"><Route /></span>
                <div>
                  <h3 className={styles.cardTitle}>{path.title}</h3>
                  {path.description && <p className={styles.cardText}>{path.description}</p>}
                </div>
              </div>
              <ol className={styles.steps}>
                {[...path.learning_path_items].sort((a, b) => a.position - b.position).map((item) => (
                  <li key={item.position}><span>{item.courses?.title ?? t("workspace.paths.unavailable", "Curso sin disponibilidad")}</span></li>
                ))}
              </ol>
            </article>
          ))}
          {data && (
            <Pagination page={page} total={data.total} pageSize={PATH_PAGE_SIZE} onChange={setPage} label={t("workspace.paths.pages", "Páginas de rutas")} />
          )}
        </section>

        <form className={styles.card} onSubmit={submit} aria-labelledby="new-path-title">
          <div className={styles.cardHeader}>
            <span className={styles.cardIcon} aria-hidden="true"><Plus /></span>
            <div>
              <h2 id="new-path-title" className={styles.cardTitle}>{t("workspace.paths.new", "Nueva ruta")}</h2>
              <p className={styles.cardText}>{t("workspace.paths.newHint", "Añade los cursos en el orden en que deben tomarse.")}</p>
            </div>
          </div>
          {catalog.loadError && <p role="alert" className={cn(styles.message, styles.messageError)}><AlertCircle aria-hidden="true" /> {catalog.loadError.message}</p>}
          <label className={styles.field}>
            {t("workspace.detail.titleLabel", "Título")}
            <input name="title" className={styles.input} maxLength={160} required />
          </label>
          <label className={styles.field}>
            {t("workspace.detail.description", "Descripción")}
            <textarea name="description" className={styles.input} rows={3} maxLength={4000} />
          </label>
          <div className={styles.field}>
            {t("workspace.paths.courseToAdd", "Curso para añadir")}
            <PremiumSelect
              ariaLabel={t("workspace.paths.courseToAdd", "Curso para añadir")} value={courseId} onChange={setCourseId}
              options={available.map((course) => ({ value: course.id, label: course.title }))}
              palette={palette} icon={BookOpen} disabled={busy}
              placeholder={t("workspace.paths.pickCourse", "Selecciona un curso")}
            />
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} disabled={!courseId || busy || selected.length >= MAX_COURSES_PER_PATH} onClick={addCourse}>
              <Plus aria-hidden="true" /> {t("workspace.paths.add", "Añadir curso")}
            </button>
          </div>
          {catalog.data && (
            <Pagination
              page={catalog.coursePage} total={catalog.data.courseTotal} pageSize={COURSE_PAGE_SIZE}
              onChange={(next) => { setCourseId(""); catalog.setCoursePage(next); }} label={t("workspace.courses.pages", "Páginas de cursos")}
            />
          )}
          {selected.length > 0 && (
            <ol className={styles.steps}>
              {selected.map((course) => (
                <li key={course.id}>
                  <span>{course.title}</span>
                  <button
                    type="button" className={styles.iconAction} disabled={busy}
                    aria-label={t("workspace.paths.remove", { title: course.title, defaultValue: "Quitar {{title}}" })}
                    onClick={() => setSelected((current) => current.filter((item) => item.id !== course.id))}
                  >
                    <X aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ol>
          )}
          <button type="submit" className={styles.primary} disabled={busy || !selected.length}>
            <Route aria-hidden="true" /> {busy ? t("workspace.detail.saving", "Guardando…") : t("workspace.paths.create", "Crear ruta")}
          </button>
          {notice && <p role="status" className={cn(styles.message, styles.messageSuccess)}><CheckCircle2 aria-hidden="true" /> {notice}</p>}
          {formError && <p role="alert" className={cn(styles.message, styles.messageError)}><AlertCircle aria-hidden="true" /> {formError}</p>}
        </form>
      </div>
    </div>
  );
}
