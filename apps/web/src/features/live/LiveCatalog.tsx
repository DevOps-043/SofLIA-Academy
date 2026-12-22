"use client";
import glass from "@/core/components/panel/AcademyGlass.module.css";
import { AcademyWave, trackGlass } from "@/core/components/panel/AcademyWave";
import { useMotionSafe } from "@/lib/utils/motion";
import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowUpRight, CalendarDays, GraduationCap, Radio } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { liveFetch } from "./client";
import { isSessionInPast } from "./session-presentation";
import type { LiveCatalog as Catalog } from "./types";
import { LiveTheme } from "./LiveTheme";
import styles from "./Live.module.css";
import { Pagination } from "./Pagination";
import { LiveSessionCard } from "./in-live/LiveSessionCard";
import { InLiveSurface } from "./in-live/InLiveSurface";
import { useSessionClock } from "./in-live/useSessionClock";
import widget from "./in-live/LiveWidget.module.css";
import inLive from "./in-live/InLive.module.css";

/** Sesiones visibles en el dashboard: una fila, como la cuadrícula de cursos. */
const DASHBOARD_SESSION_LIMIT = 4;
const DASHBOARD_REFRESH_MS = 60_000;
const AGENDA_REFRESH_MS = 30_000;

export function LiveSessionsWidget({ orgSlug }: { orgSlug: string }) {
  const { t } = useTranslation("instructor");
  const now = useSessionClock();
  const { data, error } = useSWR<Catalog>(`/api/${orgSlug}/live?period=upcoming`, liveFetch, {
    refreshInterval: DASHBOARD_REFRESH_MS,
  });
  const sessions = (data?.sessions ?? [])
    .filter((session) => !isSessionInPast(session))
    // Las transmisiones activas primero; después, por fecha de inicio.
    .sort((a, b) => Number(b.status === "live") - Number(a.status === "live") || a.starts_at.localeCompare(b.starts_at))
    .slice(0, DASHBOARD_SESSION_LIMIT);
  const broadcasting = sessions.filter((session) => session.status === "live").length;

  return (
    <section className={widget.widget} aria-label={t("inLive.widget.label", "Sesiones en vivo")}>
      <div className={widget.header}>
        <div>
          <p className={cn(widget.eyebrow, broadcasting > 0 && widget.eyebrowLive)}>
            <Radio aria-hidden="true" />
            {broadcasting > 0 ? t("inLive.widget.liveNow", "Transmitiendo ahora") : t("inLive.widget.eyebrow", "In Live")}
          </p>
          <h2 className={widget.title}>{t("inLive.widget.title", "Tus sesiones en Soflia Hub")}</h2>
          {data && !error && (
            <p className={widget.meta}>
              {t("inLive.widget.count", { count: sessions.length, defaultValue: "{{count}} sesiones próximas" })}
            </p>
          )}
        </div>
        <div className={widget.actions}>
          {data?.canTeach && (
            <Link className={widget.action} href={`/${orgSlug}/instructor`}>
              <GraduationCap aria-hidden="true" /> {t("inLive.widget.instructorPanel", "Panel de instructor")}
            </Link>
          )}
          <Link className={widget.action} href={`/${orgSlug}/live`}>
            {t("inLive.widget.agenda", "Mi agenda e historial")} <ArrowUpRight aria-hidden="true" />
          </Link>
        </div>
      </div>

      {error ? (
        <p className={widget.state}><Radio aria-hidden="true" /> {t("inLive.widget.unavailable", "In Live aún no está disponible.")}</p>
      ) : !data ? (
        <p className={widget.state} role="status"><Radio aria-hidden="true" /> {t("inLive.widget.loading", "Cargando sesiones…")}</p>
      ) : sessions.length ? (
        <div className={widget.grid}>
          {sessions.map((session, index) => (
            <LiveSessionCard key={session.id} session={session} orgSlug={orgSlug} now={now} index={index} />
          ))}
        </div>
      ) : (
        <p className={widget.state}>
          <CalendarDays aria-hidden="true" />
          {t("inLive.widget.empty", "Tus próximas sesiones aparecerán aquí cuando sean programadas.")}
        </p>
      )}
    </section>
  );
}

export function LiveCatalogPage({ orgSlug }: { orgSlug: string }) {
  const { disableHeavy } = useMotionSafe();
  const { t } = useTranslation("instructor");
  const now = useSessionClock();
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [page, setPage] = useState(0);
  const { data, error, mutate } = useSWR<Catalog>(
    `/api/${orgSlug}/live?period=${tab}&page=${page}`,
    liveFetch,
    { refreshInterval: AGENDA_REFRESH_MS },
  );
  const sessions = (data?.sessions || [])
    .filter((s) => (tab === "upcoming" ? !isSessionInPast(s) : isSessionInPast(s)))
    .sort((a, b) =>
      tab === "upcoming"
        ? a.starts_at.localeCompare(b.starts_at)
        : b.starts_at.localeCompare(a.starts_at),
    );
  return (
    <LiveTheme>
      <div className={styles.shell}>
        <Link className={styles.secondary} href={`/${orgSlug}/business-user/dashboard`}>
          <ArrowLeft size={15} /> {t("inLive.agenda.back", "Mi aprendizaje")}
        </Link>
        <InLiveSurface className={inLive.stack}>
          <section onPointerMove={trackGlass} className={cn(inLive.hero, glass.hero, glass.glint)} style={{ marginTop: 22 }} aria-labelledby="live-agenda-title">
            <AcademyWave still={disableHeavy} />
            <div className={inLive.heroCopy}>
              <p className={inLive.eyebrow}>{t("inLive.agenda.eyebrow", "Soflia In Live")}</p>
              <h1 id="live-agenda-title" className={inLive.heroTitle}>{t("inLive.agenda.title", "Tus sesiones síncronas")}</h1>
              <p className={inLive.heroDescription}>
                {t("inLive.agenda.description", "Consulta tus reuniones y webinars y ábrelos en Soflia Hub de escritorio.")}
              </p>
            </div>
            {data?.canTeach && (
              <Link href={`/${orgSlug}/instructor`} className={inLive.newSession}>
                <GraduationCap aria-hidden="true" /> {t("inLive.widget.instructorPanel", "Panel de instructor")}
              </Link>
            )}
          </section>

          <div className={inLive.segmented} role="group" aria-label={t("inLive.filters.period", "Periodo")} style={{ width: "fit-content" }}>
            {(["upcoming", "past"] as const).map((key) => (
              <button
                key={key} type="button" className={inLive.segment} aria-pressed={tab === key}
                onClick={() => { setTab(key); setPage(0); }}
              >
                {key === "upcoming" ? t("inLive.agenda.upcoming", "Próximas sesiones") : t("inLive.filters.past", "Historial")}
              </button>
            ))}
          </div>

          {error && (
            <div className={inLive.banner} role="alert">
              <span>{error.message}</span>
              <button type="button" className={inLive.bannerAction} onClick={() => void mutate()}>{t("inLive.retry", "Reintentar")}</button>
            </div>
          )}
          {!data && !error ? (
            <p role="status">{t("inLive.agenda.loading", "Cargando agenda…")}</p>
          ) : sessions.length > 0 && (
            <div className={inLive.grid}>
              {sessions.map((session, index) => (
                <LiveSessionCard key={session.id} orgSlug={orgSlug} session={session} now={now} index={index} />
              ))}
            </div>
          )}
          {data && !sessions.length && (
            <div className={inLive.emptyState}>
              <div className={inLive.emptyContent}>
                <span className={inLive.emptyIcon} aria-hidden="true"><CalendarDays /></span>
                <h3>{tab === "past" ? t("inLive.agenda.emptyPast", "Aún no hay sesiones anteriores.") : t("inLive.agenda.emptyUpcoming", "No tienes sesiones próximas.")}</h3>
              </div>
            </div>
          )}
          {data && (
            <Pagination page={page} total={data.total} pageSize={20} onChange={setPage} label={t("inLive.collection.pages", "Páginas de sesiones")} />
          )}
          <p className={inLive.collectionSummary}>
            {t("inLive.agenda.timezone", { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, defaultValue: "Horarios en tu zona local: {{zone}}." })}
          </p>
        </InLiveSurface>
      </div>
    </LiveTheme>
  );
}
