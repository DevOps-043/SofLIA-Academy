"use client";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { SessionAdministrationPanel, SessionAudiencePanel, SessionMetricsPanel, SessionRerunPanel } from "./session-management";
import { useState } from "react";
import useSWR,{mutate as revalidate} from "swr";
import { ArrowLeft, CircleStop, Settings2, UserRound, XCircle } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { HubSessionLaunch } from './HubSessionLaunch';
import { liveFetch } from "./client";
import { LiveTheme } from "./LiveTheme";
import type { LiveSession } from "./types";
import styles from "./Live.module.css";
import { RecordingPanel } from './recordings/RecordingPanel';
import { PreparationDeliveryNotice } from './PreparationDeliveryNotice';
import type { PreparationDelivery } from './preparation-delivery.contract';
import { RepeatSessionForm } from './RepeatSessionForm';
import { InLiveSurface } from "./in-live/InLiveSurface";
import { SessionDetailsHero } from "./in-live/SessionDetailsHero";
import { SessionDeliveryPanel } from "./in-live/SessionDeliveryPanel";
import { useSessionClock } from "./in-live/useSessionClock";
import details from "./in-live/SessionDetails.module.css";
import inLive from "./in-live/InLive.module.css";

interface SessionDetails { session: LiveSession; canManage: boolean; canRepeat?: boolean; canJoin?: boolean; isAdmin?: boolean; isInstructor: boolean; hub_url: string; preparation_delivery?: PreparationDelivery }

/** Ficha administrativa y acceso al escritorio. El aula se ejecuta en Hub. */
export function LiveSessionDetails({ orgSlug, sessionId, instructor = false }: { orgSlug: string; sessionId: string; instructor?: boolean }) {
  const { t } = useTranslation("instructor");
  const now = useSessionClock();
  const endpoint = `/api/${orgSlug}/live/${sessionId}`;
  const { data, error, mutate } = useSWR<SessionDetails>(instructor ? `${endpoint}?scope=mine` : endpoint, liveFetch, { refreshInterval: 30000,onSuccess:()=>{void revalidate(key=>Array.isArray(key)&&key[0]===endpoint+"/recordings");} });
  const { data: assignment } = useSWR<{ course_instructor_name: string; session_instructor_name: string }>(
    error ? `${endpoint}/assignment` : null, liveFetch,
  );
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  async function changeStatus(status: "ended" | "cancelled") {
    setBusy(true); setActionError("");
    try {
      const result = await liveFetch<{ deliveryError?: string }>(endpoint, { status }, "PATCH");
      if (result.deliveryError) setActionError(result.deliveryError);
      await mutate();
    }
    catch (failure) { setActionError(failure instanceof Error ? failure.message : "No se pudo actualizar la sesión"); }
    finally { setBusy(false); }
  }

  const session = data?.session;
  const closed = session && ["ended", "cancelled"].includes(session.status);
  const instructorTools = instructor && data?.isInstructor && session && ["scheduled", "cancelled"].includes(session.status);
  // El administrador gestiona el acceso de cualquier sesión, incluidas las programadas desde Architect.
  const canManageAudience = !error && (!!data?.isAdmin || (instructor && !!data?.isInstructor));
  const administrator = !error && !!data?.isAdmin;
  // Nueva edición: el servidor decide si el visitante es el autor del curso o si es un taller híbrido.
  const canSeeRerun = !error && !!session && (instructor || administrator);
  const sessionHref = (id: string) => `/${orgSlug}/${instructor ? "instructor/in-live" : "live"}/${id}`;
  const rerunPanel = canSeeRerun && <SessionRerunPanel key={`${endpoint}:rerun`} endpoint={endpoint} orgSlug={orgSlug} sessionHref={sessionHref} />;
  const content = <InLiveSurface className={inLive.stack}>
    <Link href={`/${orgSlug}/${instructor ? "instructor/in-live" : "live"}`} className={details.back}>
      <ArrowLeft aria-hidden="true" /> {instructor ? t("inLive.details.backInstructor", "Volver a In Live") : t("inLive.details.backAgenda", "Mi agenda")}
    </Link>
    {(error || actionError) && <p role="alert" className={cn(details.message, details.messageError)}>{actionError || error.message}</p>}
    {error && assignment && <section className={details.panel}>
      <p>{t('sessionAdmin.courseInstructor')}: {assignment.course_instructor_name}</p>
      <p>{t('sessionAdmin.sessionInstructor')}: {assignment.session_instructor_name}</p>
      <p className={details.panelText}>{t('sessionAdmin.independent')}</p>
    </section>}
    {!data && !error && <p role="status">{t("inLive.details.loading", "Cargando sesión…")}</p>}
    {session && <>
      <SessionDetailsHero session={session} now={now}>
        {!closed && data.canJoin !== false && <HubSessionLaunch orgSlug={orgSlug} sessionId={session.id} title={session.title} />}
      </SessionDetailsHero>

      <div className={details.panels}>
        <section className={details.panel} aria-labelledby="session-overview-title">
          <div className={details.panelHeader}>
            <span className={details.panelIcon} aria-hidden="true"><UserRound /></span>
            <h2 id="session-overview-title" className={details.panelTitle}>{t("inLive.details.overview", "Resumen de la sesión")}</h2>
          </div>
          {/* El panel de administración ya muestra la asignación con más detalle. */}
          {!administrator && <dl className={details.facts}>
            <div><dt>{t('sessionAdmin.sessionInstructor')}</dt><dd>{session.session_instructor_name}</dd></div>
            <div><dt>{t('sessionAdmin.courseInstructor')}</dt><dd>{session.course_instructor_name}</dd></div>
          </dl>}
          <div className={details.panelCopy}>
            {!administrator && <p className={details.panelText}>{t('sessionAdmin.independent')}</p>}
            {session.description && <p className={details.panelText}>{session.description}</p>}
            {!closed
              ? <p className={details.panelText}>{t("inLive.details.hubNote", "La reunión, el audio, el video y el chat se abren en Soflia Hub de escritorio.")}</p>
              : <p className={details.statusNote}>{session.status === "ended" ? t("inLive.details.ended", "Esta sesión está finalizada.") : t("inLive.details.cancelled", "Esta sesión está cancelada.")}</p>}
          </div>
          {data.canManage && !error && <PreparationDeliveryNotice delivery={data.preparation_delivery} refresh={() => void mutate()} />}
        </section>

        {data.canManage && !closed && (
          <section className={details.panel} aria-labelledby="session-actions-title">
            <div className={details.panelHeader}>
              <span className={details.panelIcon} aria-hidden="true"><Settings2 /></span>
              <h2 id="session-actions-title" className={details.panelTitle}>{t("inLive.details.actions", "Estado de la sesión")}</h2>
            </div>
            <p className={details.panelText}>
              {session.status === "live"
                ? t("inLive.details.endHint", "Finaliza la sesión cuando termine la transmisión en Hub.")
                : t("inLive.details.cancelHint", "Cancelar avisa a los alumnos y libera el aula programada.")}
            </p>
            <div className={details.buttons}>
              {session.status === "scheduled" && <button type="button" disabled={busy} className={cn(details.button, details.buttonDanger)} onClick={() => changeStatus("cancelled")}><XCircle aria-hidden="true" /> {t("inLive.details.cancelSession", "Cancelar sesión")}</button>}
              {session.status === "live" && <button type="button" disabled={busy} className={cn(details.button, details.buttonPrimary)} onClick={() => changeStatus("ended")}><CircleStop aria-hidden="true" /> {t("inLive.details.endSession", "Finalizar sesión")}</button>}
            </div>
          </section>
        )}

        {instructorTools && (
          <SessionDeliveryPanel
            orgSlug={orgSlug} sessionId={session.id}
            canSend={session.status === "scheduled" && Date.parse(session.starts_at) > now}
          />
        )}
      </div>
    </>}
    {session && session.status !== "cancelled" && <div id="grabaciones" className={details.extraPanels}>
      <RecordingPanel key={endpoint} orgSlug={orgSlug} sessionId={sessionId} ended={session.status === "ended"} />
    </div>}
    {(administrator || canManageAudience || canSeeRerun || data?.canRepeat) && <div className={details.management}>
      {!error && data?.canRepeat && session?.status === 'ended' && <RepeatSessionForm
        key={`${orgSlug}:${sessionId}:repeat`} endpoint={endpoint} orgSlug={orgSlug} title={session.title} />}
      {closed && rerunPanel}
      {administrator && <SessionAdministrationPanel endpoint={endpoint} onSaved={mutate} />}
      {canManageAudience && <SessionAudiencePanel key={endpoint} endpoint={endpoint} />}
      {/* Mismo permiso que la audiencia: instructor asignado o administrador de la organización. */}
      {canManageAudience && session && <SessionMetricsPanel key={`${endpoint}:metrics`} endpoint={endpoint} />}
      {!closed && rerunPanel}
    </div>}

  </InLiveSurface>;
  return instructor ? <div>{content}</div> : <LiveTheme><main className={styles.shell}>{content}</main></LiveTheme>;
}
