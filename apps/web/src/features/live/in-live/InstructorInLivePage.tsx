"use client";

import glass from "@/core/components/panel/AcademyGlass.module.css";
import { trackGlass } from "@/core/components/panel/AcademyWave";
import { PanelHero } from "@/features/instructor/workspace/PanelHero";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarPlus, MessageSquare, Plus, Radio, RotateCcw, Users, BookOpen, CalendarX2 } from "lucide-react";
import { ToastNotification } from "@/core/components/ToastNotification/ToastNotification";
import { AgendaImport } from "../AgendaImport";
import { InstructorAccessForm } from "../InstructorAccessForm";
import { Pagination } from "../Pagination";
import { useInstructorWorkspace } from "../useInstructorWorkspace";
import { InLiveSurface } from "./InLiveSurface";
import { InLiveToolbar } from "./InLiveToolbar";
import { InLiveSectionNav, type InLiveTab } from "./InLiveSectionNav";
import { LiveSessionCard } from "./LiveSessionCard";
import { NewSessionDialog } from "./new-session/NewSessionDialog";
import { useInLiveFilters } from "./useInLiveFilters";
import { useSessionClock } from "./useSessionClock";
import styles from "./InLive.module.css";

/** Debe coincidir con SESSION_PAGE_SIZE del catálogo en el servidor. */
const SESSION_PAGE_SIZE = 20;
/** Los avisos de invitaciones fallidas duran más: el instructor debe poder leer la causa. */
const DELIVERY_WARNING_TOAST_MS = 12_000;

export function InstructorInLivePage({ orgSlug }: { orgSlug: string }) {
  const { t } = useTranslation("instructor");
  const state = useInstructorWorkspace(orgSlug, true);
  const { data, loadError } = state;
  const filters = useInLiveFilters(data?.sessions ?? []);
  const now = useSessionClock();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [tab, setTab] = useState<InLiveTab>("sessions");
  const base = `/${orgSlug}/instructor`;

  // El panel del instructor y el retorno OAuth del calendario abren directamente el formulario.
  useEffect(() => {
    if (window.location.hash === "#programar" || searchParams?.get("calendar")) setDialogOpen(true);
  }, [searchParams]);

  function openDialog() {
    state.clearFeedback();
    setDialogOpen(true);
  }

  /** Al cerrar, retira `?calendar=…#programar` para que el aviso del OAuth no reaparezca. */
  function changeDialog(open: boolean) {
    setDialogOpen(open);
    if (!open && pathname && (searchParams?.get("calendar") || window.location.hash)) {
      router.replace(pathname, { scroll: false });
    }
  }

  if (!data && !loadError) return <InLiveSkeleton label={t("inLive.loading", "Cargando sesiones…")} />;

  const toastMessage = state.deliveryWarning ? `${state.notice} ${state.deliveryWarning}`.trim() : state.notice;
  const stats = data ? [
    { icon: Radio, label: t("inLive.stats.sessions", "Sesiones totales"), value: data.stats.sessions },
    { icon: Users, label: t("inLive.stats.attendees", "Asistentes únicos"), value: data.stats.attendees },
    { icon: MessageSquare, label: t("inLive.stats.responses", "Respuestas en sesión"), value: data.stats.responses },
    { icon: BookOpen, label: t("inLive.stats.courses", "Cursos vinculados"), value: data.courseTotal },
  ] : [];

  return (
    <InLiveSurface>
      <div className={styles.stack}>
        <PanelHero
          titleId="in-live-title"
          icon={tab === "sessions" ? Radio : Users}
          eyebrow={t("inLive.hero.eyebrow", "Sesiones síncronas")}
          title={tab === "sessions" ? t("inLive.hero.title", "In Live") : t("inLive.nav.instructors", "Instructores")}
          description={tab === "sessions"
            ? t("inLive.hero.description", "Programa, transmite y consulta el historial de tus reuniones y webinars en SofLIA Hub.")
            : t("inLive.access.description", "Habilita In Live para un miembro activo de SofLIA Academy en esta organización. Los cursos se asignan por separado.")}
        >
          <div className={styles.liveActions}>
            {data && <InLiveSectionNav
              tab={tab} onTabChange={setTab} showInstructors={data.isAdmin}
              broadcasting={data.sessions.some((session) => session.status === "live")}
            />}
            {tab === "sessions" && (
              <button type="button" className={styles.newSession} onClick={openDialog} disabled={!data}>
                <Plus aria-hidden="true" /> {t("inLive.hero.newSession", "Nueva sesión")}
              </button>
            )}
          </div>
        </PanelHero>

        {loadError && (
          <div className={styles.banner} role="alert">
            <span>{loadError.message}</span>
            <button type="button" className={styles.bannerAction} onClick={() => void state.reload()}>
              {t("inLive.retry", "Reintentar")}
            </button>
          </div>
        )}

        {data && tab === "instructors" && data.isAdmin && (
          <div id="in-live-panel-instructors" role="tabpanel">
            <InstructorAccessForm key={orgSlug} orgSlug={orgSlug} />
          </div>
        )}

        {data && (
          <>
            {tab === "sessions" && <div id="in-live-panel-sessions" role="tabpanel" className={styles.stack}>
              <div className={styles.agenda}>
                <AgendaImport key={orgSlug} orgSlug={orgSlug} courses={data.courses} completed={() => state.reload()} />
              </div>
            <dl className={`${styles.stats} ${glass.glint}`} onPointerMove={trackGlass}>
              {stats.map(({ icon: Icon, label, value }, index) => (
                <div key={label} className={styles.stat} style={{ animationDelay: `${index * 50}ms` }}>
                  <span className={styles.statIcon} aria-hidden="true"><Icon /></span>
                  <div><dt>{label}</dt><dd>{value ?? 0}</dd></div>
                </div>
              ))}
            </dl>

            <InLiveToolbar
              searchTerm={filters.searchTerm} onSearchChange={filters.setSearchTerm}
              period={state.period} onPeriodChange={(period) => { state.setPage(0); state.setPeriod(period); }}
              courseId={filters.courseId} onCourseChange={filters.setCourseId}
              courseOptions={filters.courseOptions} allCoursesValue={filters.allCoursesValue}
              sessionType={filters.sessionType} onSessionTypeChange={filters.setSessionType}
              viewMode={filters.viewMode} onViewModeChange={filters.setViewMode}
            />

            <header className={styles.collectionHeader}>
              <div>
                <h2 className={styles.collectionTitle}>
                  {state.period === "upcoming"
                    ? t("inLive.collection.upcoming", "Próximas sesiones")
                    : t("inLive.collection.past", "Historial de sesiones")}
                </h2>
                <p className={styles.collectionSummary} aria-live="polite">
                  {t("inLive.collection.summary", {
                    shown: filters.filteredSessions.length, total: data.total,
                    defaultValue: "{{shown}} de {{total}} sesiones",
                  })}
                </p>
              </div>
              {data.isAdmin && (
                <label className={styles.orgToggle}>
                  <input
                    type="checkbox" checked={state.organizationSessions}
                    onChange={(event) => { state.setPage(0); state.setOrganizationSessions(event.target.checked); }}
                  />
                  {t("sessionAdmin.organizationSessions", "Ver todas las sesiones de esta organización")}
                </label>
              )}
            </header>

            {filters.filteredSessions.length ? (
              <div className={filters.viewMode === "grid" ? styles.grid : styles.list}>
                {filters.filteredSessions.map((session, index) => (
                  <LiveSessionCard
                    key={session.id} session={session} orgSlug={orgSlug} now={now} index={index}
                    variant={filters.viewMode} detailsHref={`${base}/in-live/${session.id}`}
                  />
                ))}
              </div>
            ) : (
              <EmptySessions
                period={state.period}
                filtered={filters.hasActiveFilters && data.sessions.length > 0}
                onClear={filters.clearFilters}
                onCreate={openDialog}
              />
            )}

            <div className={styles.pagination}>
              <Pagination
                page={state.page} total={data.total} pageSize={SESSION_PAGE_SIZE} onChange={state.setPage}
                label={t("inLive.collection.pages", "Páginas de sesiones")}
              />
            </div>
            </div>}

            <NewSessionDialog
              open={dialogOpen} onOpenChange={changeDialog}
              orgSlug={orgSlug} courses={data.courses} busy={state.busy}
              error={state.scheduleError} schedule={state.schedule}
              onScheduled={() => changeDialog(false)}
            />
          </>
        )}
      </div>

      <ToastNotification
        isOpen={Boolean(toastMessage) && !dialogOpen}
        onClose={state.clearFeedback}
        message={toastMessage}
        type={state.deliveryWarning ? "error" : "success"}
        duration={state.deliveryWarning ? DELIVERY_WARNING_TOAST_MS : undefined}
        position="top-right"
      />
    </InLiveSurface>
  );
}

function EmptySessions({ period, filtered, onClear, onCreate }: {
  period: "upcoming" | "past"; filtered: boolean; onClear: () => void; onCreate: () => void;
}) {
  const { t } = useTranslation("instructor");
  const [title, body] = filtered
    ? [t("inLive.empty.noResultsTitle", "Sin resultados"), t("inLive.empty.noResultsBody", "Ninguna sesión de esta página coincide con los filtros.")]
    : period === "upcoming"
      ? [t("inLive.empty.upcomingTitle", "No hay sesiones programadas"), t("inLive.empty.upcomingBody", "Crea una reunión o un webinar para tus alumnos y aparecerá aquí.")]
      : [t("inLive.empty.pastTitle", "Aún no hay historial"), t("inLive.empty.pastBody", "Las reuniones y webinars finalizados aparecerán aquí.")];

  return (
    <div className={styles.emptyState}>
      <div className={styles.emptyContent}>
        <span className={styles.emptyIcon} aria-hidden="true">{filtered ? <RotateCcw /> : <CalendarX2 />}</span>
        <h3>{title}</h3>
        <p>{body}</p>
        {filtered ? (
          <button type="button" className={styles.primaryAction} onClick={onClear}>
            <RotateCcw aria-hidden="true" /> {t("inLive.empty.clear", "Limpiar filtros")}
          </button>
        ) : period === "upcoming" && (
          <button type="button" className={styles.primaryAction} onClick={onCreate}>
            <CalendarPlus aria-hidden="true" /> {t("inLive.empty.create", "Programar una sesión")}
          </button>
        )}
      </div>
    </div>
  );
}

function InLiveSkeleton({ label }: { label: string }) {
  return (
    <InLiveSurface>
      <div className={styles.stack} role="status" aria-label={label}>
        <div className={`${styles.skeleton} ${styles.skeletonHero}`} />
        <div className={`${styles.skeleton} ${styles.skeletonBar}`} />
        <div className={`${styles.skeleton} ${styles.skeletonBar}`} />
        <div className={styles.grid}>
          {Array.from({ length: 3 }, (_, index) => <div key={index} className={`${styles.skeleton} ${styles.skeletonCard}`} />)}
        </div>
      </div>
    </InLiveSurface>
  );
}
