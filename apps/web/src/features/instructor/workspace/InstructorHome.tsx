"use client";

import glass from "@/core/components/panel/AcademyGlass.module.css";
import { trackGlass } from "@/core/components/panel/AcademyWave";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import {
  ArrowUpRight, BarChart3, BookOpen, CalendarPlus, ClipboardCheck, GraduationCap, MessageSquare, Radio, Route,
  Star, TrendingUp, Users, type LucideIcon,
} from "lucide-react";
import type { LiveCatalog } from "@/features/live/types";
import { isSessionInPast } from "@/features/live/session-presentation";
import { LiveSessionCard } from "@/features/live/in-live/LiveSessionCard";
import { useSessionClock } from "@/features/live/in-live/useSessionClock";
import inLive from "@/features/live/in-live/InLive.module.css";
import { InstructorCourseCard } from "./InstructorCourseCard";
import { PanelHero, PanelStats } from "./PanelHero";
import styles from "./Workspace.module.css";

/** Elementos visibles por bloque en el inicio; el resto vive en su sección. */
const HOME_PREVIEW_LIMIT = 4;

interface QuickAction {
  id: string;
  icon: LucideIcon;
  title: string;
  description: string;
}

export function InstructorHome({ orgSlug, catalog }: { orgSlug: string; catalog: LiveCatalog }) {
  const { t } = useTranslation("instructor");
  const now = useSessionClock();
  const base = `/${orgSlug}/instructor`;
  const pendingSessions = catalog.sessions
    .filter((session) => !isSessionInPast(session, now))
    .sort((a, b) => Number(b.status === "live") - Number(a.status === "live") || a.starts_at.localeCompare(b.starts_at));
  const upcoming = pendingSessions.slice(0, HOME_PREVIEW_LIMIT);
  const courses = catalog.courses.slice(0, HOME_PREVIEW_LIMIT);

  const quickActions: QuickAction[] = [
    { id: "in-live", icon: Radio, title: t("workspace.home.quick.inLive", "In Live"), description: t("workspace.home.quick.inLiveText", "Programa reuniones y webinars en Soflia Hub.") },
    { id: "courses", icon: BookOpen, title: t("workspace.views.courses.title", "Mis cursos"), description: t("workspace.home.quick.coursesText", "Edita módulos, lecciones y actividades.") },
    { id: "statistics", icon: BarChart3, title: t("workspace.views.statistics.title", "Estadísticas"), description: t("workspace.home.quick.statisticsText", "Revisa el avance de tus alumnos.") },
    { id: "messages", icon: MessageSquare, title: t("workspace.views.messages.title", "Mensajes"), description: t("workspace.home.quick.messagesText", "Envía avisos y retroalimentación.") },
    { id: "reviews", icon: Star, title: t("workspace.views.reviews.title", "Reseñas"), description: t("workspace.home.quick.reviewsText", "Lee la opinión de tu grupo.") },
    { id: "learning-paths", icon: Route, title: t("workspace.home.quick.paths", "Rutas de aprendizaje"), description: t("workspace.home.quick.pathsText", "Ordena tus cursos en un recorrido.") },
  ];

  return (
    <div className={inLive.stack}>
      <PanelHero
        icon={GraduationCap} titleId="instructor-home-title"
        eyebrow={t("workspace.home.eyebrow", "Espacio del instructor")}
        title={t("workspace.home.title", "Panel del instructor")}
        description={t("workspace.home.description", "Consulta tu actividad, programa sesiones en vivo y entra a las herramientas de tus cursos.")}
      >
        <Link href={`${base}/in-live#programar`} className={inLive.newSession}>
          <CalendarPlus aria-hidden="true" /> {t("workspace.home.schedule", "Programar sesión")}
        </Link>
      </PanelHero>

      <section className={styles.section} aria-labelledby="instructor-activity">
        <header className={styles.sectionHeader}>
          <h2 id="instructor-activity" className={styles.sectionTitle}>{t("workspace.home.activity", "Actividad de enseñanza")}</h2>
        </header>
        <PanelStats
          label={t("workspace.home.learningStats", "Aprendizaje")}
          items={[
            { icon: BookOpen, label: t("workspace.stats.courses", "Cursos vinculados"), value: catalog.courseTotal },
            { icon: Users, label: t("workspace.stats.learners", "Alumnos de los cursos"), value: catalog.stats.learners ?? 0 },
            { icon: ClipboardCheck, label: t("workspace.stats.completed", "Cursos completados"), value: catalog.stats.completed ?? 0 },
            { icon: TrendingUp, label: t("workspace.stats.progress", "Avance promedio"), value: `${catalog.stats.averageProgress ?? 0}%` },
          ]}
        />
        <PanelStats
          label={t("workspace.home.liveStats", "Sesiones en vivo")}
          items={[
            { icon: Radio, label: t("inLive.stats.sessions", "Sesiones totales"), value: catalog.stats.sessions ?? 0 },
            { icon: Users, label: t("inLive.stats.attendees", "Asistentes únicos"), value: catalog.stats.attendees ?? 0 },
            { icon: MessageSquare, label: t("inLive.stats.responses", "Respuestas en sesión"), value: catalog.stats.responses ?? 0 },
            { icon: CalendarPlus, label: t("workspace.stats.upcoming", "Próximas sesiones"), value: pendingSessions.length },
          ]}
        />
      </section>

      <nav className={styles.section} aria-labelledby="instructor-shortcuts">
        <header className={styles.sectionHeader}>
          <h2 id="instructor-shortcuts" className={styles.sectionTitle}>{t("workspace.home.shortcuts", "Herramientas")}</h2>
        </header>
        <div className={styles.quickGrid}>
          {quickActions.map(({ id, icon: Icon, title, description }, index) => (
            <Link key={id} href={`${base}/${id}`} onPointerMove={trackGlass} className={`${styles.quickCard} ${glass.glint}`} style={{ animationDelay: `${index * 40}ms` }}>
              <span className={styles.quickIcon} aria-hidden="true"><Icon /></span>
              <span className={styles.quickCopy}><strong>{title}</strong><span>{description}</span></span>
              <ArrowUpRight className={styles.quickArrow} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </nav>

      <section className={styles.section} aria-labelledby="instructor-upcoming">
        <header className={styles.sectionHeader}>
          <div>
            <h2 id="instructor-upcoming" className={styles.sectionTitle}>{t("workspace.stats.upcoming", "Próximas sesiones")}</h2>
            <p className={styles.sectionSummary}>{t("workspace.home.upcomingHint", "Tus transmisiones en Soflia Hub")}</p>
          </div>
          <Link href={`${base}/in-live`} className={styles.sectionLink}>
            {t("workspace.home.seeAll", "Ver todo")} <ArrowUpRight aria-hidden="true" />
          </Link>
        </header>
        {upcoming.length ? (
          <div className={inLive.grid}>
            {upcoming.map((session, index) => (
              <LiveSessionCard key={session.id} session={session} orgSlug={orgSlug} now={now} index={index} detailsHref={`${base}/in-live/${session.id}`} />
            ))}
          </div>
        ) : (
          <div className={inLive.emptyState}>
            <div className={inLive.emptyContent}>
              <span className={inLive.emptyIcon} aria-hidden="true"><Radio /></span>
              <h3>{t("inLive.empty.upcomingTitle", "No hay sesiones programadas")}</h3>
              <p>{t("inLive.empty.upcomingBody", "Crea una reunión o un webinar para tus alumnos y aparecerá aquí.")}</p>
              <Link href={`${base}/in-live#programar`} className={inLive.primaryAction}>
                <CalendarPlus aria-hidden="true" /> {t("inLive.empty.create", "Programar una sesión")}
              </Link>
            </div>
          </div>
        )}
      </section>

      {courses.length > 0 && (
        <section className={styles.section} aria-labelledby="instructor-home-courses">
          <header className={styles.sectionHeader}>
            <div>
              <h2 id="instructor-home-courses" className={styles.sectionTitle}>{t("workspace.views.courses.title", "Mis cursos")}</h2>
              <p className={styles.sectionSummary}>
                {t("workspace.courses.summary", { shown: courses.length, total: catalog.courseTotal, defaultValue: "{{shown}} de {{total}} cursos" })}
              </p>
            </div>
            <Link href={`${base}/courses`} className={styles.sectionLink}>
              {t("workspace.home.seeAll", "Ver todo")} <ArrowUpRight aria-hidden="true" />
            </Link>
          </header>
          <div className={inLive.grid}>
            {courses.map((course, index) => (
              <InstructorCourseCard
                key={course.id} course={course} index={index} href={`${base}/courses/${course.id}`}
                toolLabel={t("workspace.views.courses.tool", "Contenido")} toolIcon={BookOpen}
                ctaLabel={t("workspace.views.courses.cta", "Editar contenido")}
                caption={t("workspace.courses.caption", "Curso de tu autoría")}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
