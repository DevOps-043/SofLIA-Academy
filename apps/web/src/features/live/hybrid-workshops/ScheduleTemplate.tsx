"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CalendarPlus, RotateCw } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { liveFetch } from "../client";
import { LiveDateTimeField, toLiveDateTimeValue } from "../components/LiveDateTimeField";
import { LIVE_SESSION_TITLE_MAX_LENGTH } from "../schemas";
import { SCHEDULING_SLOT_TAKEN, type SchedulingReservation } from "../scheduling-guide.contract";
import { useHybridLabels } from "./useHybridLabels";
import styles from "./HybridWorkshops.module.css";

interface ScheduleTemplateProps {
  endpoint: string;
  templateId: string;
  templateTitle: string;
  minutes: number;
  completed: () => Promise<unknown>;
  reservation?: SchedulingReservation | null;
}

function toLocalInput(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

/**
 * Programa una edición desde la plantilla aprobada. El requestId se conserva entre reintentos
 * para que el servidor deduplique; solo se descarta si el horario ya está ocupado.
 */
export function ScheduleTemplate({ endpoint, templateId, templateTitle, minutes, completed, reservation }: ScheduleTemplateProps) {
  const { t, duration: formatDuration } = useHybridLabels();
  const [startsAt, setStartsAt] = useState(() => reservation ? toLocalInput(reservation.startsAt) : "");
  const [title, setTitle] = useState("");
  const [titleLocked, setTitleLocked] = useState(false);
  const [requestId, setRequestId] = useState<string | undefined>(reservation?.requestId);
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const dateId = useId();
  const needsTitle = templateTitle.length > LIVE_SESSION_TITLE_MAX_LENGTH;

  const hasChanges = Boolean(title || (!reservation && startsAt));
  useEffect(() => {
    if (!hasChanges) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasChanges]);

  async function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || reservation?.canResume === false) return;
    const trimmedTitle = title.trim();
    if (needsTitle && (!trimmedTitle || trimmedTitle.length > LIVE_SESSION_TITLE_MAX_LENGTH)) {
      setError(t("hybridWorkspace.schedule.titleRequired", { max: LIVE_SESSION_TITLE_MAX_LENGTH,
        defaultValue: `Escribe un título de hasta ${LIVE_SESSION_TITLE_MAX_LENGTH} caracteres para el aula.` }));
      return;
    }
    const time = new Date(reservation?.startsAt ?? startsAt);
    if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) {
      setError(t("hybridWorkspace.schedule.futureDate", "Selecciona una fecha y hora futura."));
      return;
    }
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setSubmitting(true);
    submittingRef.current = true;
    setTitleLocked(true);
    setError("");
    try {
      await liveFetch(endpoint, {
        templateId, requestId: id, startsAt: time.toISOString(), ...(needsTitle ? { title: trimmedTitle } : {}),
      });
      await completed();
      setRequestId(undefined);
      setStartsAt("");
      setTitle("");
      setTitleLocked(false);
    } catch (failure) {
      if (failure instanceof Error && failure.cause === SCHEDULING_SLOT_TAKEN) {
        setRequestId(undefined);
        setTitleLocked(false);
      }
      setError(failure instanceof Error ? failure.message : t("hybridWorkspace.schedule.failed", "No se pudo programar la sesión"));
    } finally { setSubmitting(false); submittingRef.current = false; }
  }

  if (reservation?.canResume === false) return <p role="status" className={cn(styles.message, styles.messageWarning)}>
    {t("hybridScheduling.cannotResume", "La reserva pertenece a otro instructor o revisión. Un administrador debe conciliarla antes de continuar; no se creará otra reunión.")}
  </p>;
  if (reservation && Date.parse(reservation.startsAt) <= Date.now()) return <p role="status" className={cn(styles.message, styles.messageWarning)}>
    {t("hybridScheduling.reservationExpired", "La fecha reservada ya pasó. Solicita a un administrador que concilie esta programación antes de continuar; no crees otra reunión.")}
  </p>;

  return <form onSubmit={schedule} className={styles.schedule}>
    <div className={styles.scheduleIntro}>
      <p className={styles.label}>{t("hybridWorkspace.schedule.title", "Programar una edición")}</p>
      <p className={styles.muted}>{needsTitle
        ? t("hybridReview.customTitle", "Esta plantilla supera el límite del aula. Elige un título breve para Academy y Hub; se conserva la preparación aprobada.")
        : t("hybridReview.templateTitle", "El título del aula en Academy y Hub se toma de esta plantilla aprobada.")}</p>
    </div>
    <div className={styles.fields}>
      {needsTitle && <label className={styles.field}>
        {t("hybridWorkspace.schedule.customTitleLabel", { max: LIVE_SESSION_TITLE_MAX_LENGTH,
          defaultValue: `Título del aula en Hub · máximo ${LIVE_SESSION_TITLE_MAX_LENGTH} caracteres` })}
        <input className={styles.input} required maxLength={LIVE_SESSION_TITLE_MAX_LENGTH} value={title}
          disabled={submitting || titleLocked} onChange={event => setTitle(event.target.value)} />
      </label>}
      <div className={styles.field}>
        <label htmlFor={dateId}>
          {t("hybridWorkspace.schedule.dateLabel", { duration: formatDuration(minutes), defaultValue: `Fecha y hora local · ${formatDuration(minutes)}` })}
        </label>
        <p className={styles.muted}>{t("hybridWorkspace.schedule.zone", "Zona horaria del dispositivo")} · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
        <LiveDateTimeField id={dateId} required value={startsAt} min={toLiveDateTimeValue(new Date())}
          disabled={submitting || Boolean(requestId)} onChange={setStartsAt} />
      </div>
    </div>
    <div className={styles.actions}>
      <button type="submit" className={cn(styles.button, styles.buttonPrimary)} disabled={submitting}>
        {requestId ? <RotateCw aria-hidden="true" /> : <CalendarPlus aria-hidden="true" />}
        {submitting
          ? t("hybridWorkspace.schedule.submitting", "Programando…")
          : requestId
            ? t("hybridWorkspace.schedule.retry", "Consultar o reintentar programación")
            : t("hybridWorkspace.schedule.submit", "Programar sesión")}
      </button>
    </div>
    {error && <p role="alert" className={cn(styles.message, styles.messageError)}>{error}</p>}
  </form>;
}
