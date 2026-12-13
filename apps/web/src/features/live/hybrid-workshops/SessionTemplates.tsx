"use client";

import Link from "next/link";
import { CalendarRange, History, RefreshCw } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { SessionTemplate } from "./SessionTemplate";
import type { HybridWorkshopsState } from "./useHybridWorkshops";
import { useHybridLabels } from "./useHybridLabels";
import styles from "./HybridWorkshops.module.css";

/** Plantillas aprobadas de cada sesión en vivo y su programación por ediciones. */
export function SessionTemplates({ state, orgSlug }: { state: HybridWorkshopsState; orgSlug: string }) {
  const { t } = useHybridLabels();
  const { review, currentGuide, guide, selected, endpoint } = state;
  if (!review || !endpoint) return null;
  const { delivery, session_preparations: preparations } = review.publication;

  return <section id="hybrid-sessions" className={styles.card} aria-labelledby="hybrid-sessions-title">
    <div className={styles.sectionHeader}>
      <span className={styles.sectionIcon} aria-hidden="true"><CalendarRange /></span>
      <div>
        <h3 id="hybrid-sessions-title" className={styles.sectionTitle}>{t("hybridWorkspace.sessions", "Preparación de las sesiones")}</h3>
        <p className={styles.sectionHint}>{review.canSchedule && currentGuide?.canSchedule
          ? t("hybridWorkspace.sessionsScheduleHint", "Usa la plantilla aprobada para programar ediciones del taller en distintas fechas.")
          : t("hybridWorkspace.sessionsHint", "Agenda y documentos aprobados para conducir cada sesión en vivo.")}</p>
      </div>
    </div>

    {review.canSchedule && !currentGuide && !guide.error && <p role="status" className={styles.muted}>
      {t("hybridScheduling.loading", "Comprobando cómo programar este curso…")}
    </p>}
    {guide.error && <div role="alert" className={cn(styles.message, styles.messageError)}>
      <p>{t("hybridScheduling.loadError", "No se pudo comprobar la programación. Actualiza el estado antes de continuar.")}</p>
      <button className={styles.button} type="button" onClick={() => void state.refreshSchedule()}>
        <RefreshCw aria-hidden="true" /> {t("hybridScheduling.refresh", "Actualizar estado")}
      </button>
    </div>}

    {preparations.map(preparation => {
      const { session_id } = preparation;
      const session = delivery.sessions.find(item => item.session_id === session_id);
      const templateGuide = currentGuide?.templates.find(item => item.id === session_id);
      const reservation = templateGuide?.reservation;
      const editions = currentGuide?.sessions.filter(item => item.templateId === session_id ||
        (!item.templateId && item.id === templateGuide?.sessionId)) ?? [];
      const canSchedule = !guide.error && review.canSchedule && currentGuide?.enabled &&
        currentGuide.canSchedule && currentGuide.publicationId === selected && !!templateGuide;
      return <SessionTemplate key={session_id} orgSlug={orgSlug} preparation={preparation} session={session} editions={editions}
        schedule={canSchedule ? {
          endpoint: `${endpoint}/schedule`, reservation,
          key: `${selected}:${session_id}:${reservation?.requestId ?? "new"}`,
          completed: state.refreshSchedule,
        } : undefined} />;
    })}

    {currentGuide?.hasMoreSessions && <Link className={styles.link} href={`/${orgSlug}/instructor/in-live`}>
      <History aria-hidden="true" /> {t("hybridScheduling.moreSessions", "Consultar el historial de sesiones")}
    </Link>}
  </section>;
}
