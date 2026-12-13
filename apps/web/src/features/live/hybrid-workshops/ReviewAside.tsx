"use client";

import { CheckCircle2, Rocket, XCircle } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import type { HybridWorkshopsState } from "./useHybridWorkshops";
import type { HybridReview } from "./types";
import { useHybridLabels } from "./useHybridLabels";
import styles from "./HybridWorkshops.module.css";

function ReviewStats({ review }: { review: HybridReview }) {
  const { t, duration } = useHybridLabels();
  const { delivery, lessons } = review.publication;
  const selfPaced = delivery.route.reduce((total, segment) => total + (segment.kind === "ASYNCHRONOUS" ? segment.minutes : 0), 0);
  const live = delivery.sessions.reduce((total, session) => total + session.minutes, 0);
  const stats = [
    { label: t("hybridWorkspace.stats.liveSessions", "Sesiones en vivo"), value: String(delivery.sessions.length) },
    { label: t("hybridWorkspace.stats.lessons", "Lecciones en Academy"), value: String(lessons.length) },
    { label: t("hybridWorkspace.stats.liveTime", "Tiempo en vivo"), value: duration(live) },
    { label: t("hybridWorkspace.stats.selfPacedTime", "Autoestudio"), value: duration(selfPaced) },
  ];
  return <dl className={styles.stats}>
    {stats.map(stat => <div key={stat.label} className={styles.stat}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>)}
  </dl>;
}

/** Aprobación o rechazo de la revisión y activación del curso, siempre con confirmación. */
function ReviewDecisionCard({ state }: { state: HybridWorkshopsState }) {
  const { t } = useHybridLabels();
  const { review, decision, setDecision, confirmActivation, setConfirmActivation, submitting } = state;
  if (!review) return null;
  const canDecide = review.canReview && review.status === "RECEIVED";
  if (!canDecide && !review.canActivate) return null;

  return <section className={styles.decision} aria-labelledby="hybrid-decision-title">
    <h3 id="hybrid-decision-title" className={styles.sectionTitle}>
      {canDecide ? t("hybridWorkspace.decisionTitle", "Decisión de la revisión") : t("hybridWorkspace.activationTitle", "Publicación del curso")}
    </h3>
    {canDecide && (decision
      ? <div className={styles.confirm} role="group" aria-label={t("hybridWorkspace.confirmDecision", "Confirmar decisión")}>
        <p className={styles.muted}>{t("hybridWorkspace.decisionRecorded", "La decisión quedará registrada en esta revisión.")}</p>
        <div className={styles.actions}>
          <button type="button" className={cn(styles.button, decision === "APPROVED" ? styles.buttonPrimary : styles.buttonDanger)}
            disabled={submitting} onClick={() => void state.decide()}>
            {decision === "APPROVED" ? t("hybridWorkspace.confirmApprove", "Confirmar aprobación") : t("hybridWorkspace.confirmReject", "Confirmar rechazo")}
          </button>
          <button type="button" className={styles.button} disabled={submitting} onClick={() => setDecision(undefined)}>{t("hybridWorkspace.back", "Volver")}</button>
        </div>
      </div>
      : <>
        <p className={styles.muted}>{t("hybridWorkspace.decisionHint", "La decisión aplica al contenido de Academy y a la preparación de las sesiones.")}</p>
        <div className={styles.actions}>
          <button type="button" className={cn(styles.button, styles.buttonPrimary)} onClick={() => setDecision("APPROVED")}>
            <CheckCircle2 aria-hidden="true" /> {t("hybridWorkspace.approve", "Aprobar")}
          </button>
          <button type="button" className={cn(styles.button, styles.buttonDanger)} onClick={() => setDecision("REJECTED")}>
            <XCircle aria-hidden="true" /> {t("hybridWorkspace.reject", "Rechazar")}
          </button>
        </div>
      </>)}
    {review.canActivate && (confirmActivation
      ? <div className={styles.confirm} role="group" aria-label={t("hybridWorkspace.confirmActivationLabel", "Confirmar activación")}>
        <p className={styles.muted}>{t("hybridWorkspace.activationHint", "El curso aparecerá en el catálogo de esta organización y el instructor podrá programar sus sesiones.")}</p>
        <div className={styles.actions}>
          <button type="button" className={cn(styles.button, styles.buttonPrimary)} disabled={submitting} onClick={() => void state.activate()}>
            {t("hybridWorkspace.confirmActivation", "Confirmar activación")}
          </button>
          <button type="button" className={styles.button} disabled={submitting} onClick={() => setConfirmActivation(false)}>{t("hybridWorkspace.back", "Volver")}</button>
        </div>
      </div>
      : <div className={styles.actions}>
        <button type="button" className={cn(styles.button, styles.buttonPrimary)} onClick={() => setConfirmActivation(true)}>
          <Rocket aria-hidden="true" /> {t("hybridWorkspace.activate", "Activar curso")}
        </button>
      </div>)}
  </section>;
}

/** Columna lateral: decisión pendiente, cifras del taller y accesos a cada sección. */
export function ReviewAside({ state }: { state: HybridWorkshopsState }) {
  const { t } = useHybridLabels();
  if (!state.review) return null;
  const sections = [
    { href: "#hybrid-route", label: t("hybridWorkspace.route", "Recorrido") },
    { href: "#hybrid-content", label: t("hybridWorkspace.content", "Contenido de Academy") },
    { href: "#hybrid-sessions", label: t("hybridWorkspace.sessions", "Preparación de las sesiones") },
  ];
  return <aside className={styles.aside} aria-label={t("hybridWorkspace.summary", "Resumen del taller")}>
    <ReviewDecisionCard state={state} />
    <section className={styles.card}>
      <p className={styles.label}>{t("hybridWorkspace.summary", "Resumen del taller")}</p>
      <ReviewStats review={state.review} />
      <nav aria-label={t("hybridWorkspace.sectionsNav", "Secciones de la revisión")}>
        <ul className={styles.nav}>
          {sections.map(section => <li key={section.href}><a href={section.href}>{section.label} <span aria-hidden="true">→</span></a></li>)}
        </ul>
      </nav>
    </section>
  </aside>;
}
