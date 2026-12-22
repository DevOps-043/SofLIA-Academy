"use client";

import { AcademyWave } from "@/core/components/panel/AcademyWave";
import { useMotionSafe } from "@/lib/utils/motion";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { AlertCircle, CalendarPlus, CheckCircle2, Radio, X } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { liveFetch } from "./client";
import { courseSchedulingGuideSchema, type CourseSchedulingGuide } from "./scheduling-guide.contract";
import { CourseSchedulingGuidance } from "./CourseSchedulingGuidance";
import { LIVE_SESSION_DESCRIPTION_MAX_LENGTH, LIVE_SESSION_TITLE_MAX_LENGTH } from "./schemas";
import type { LiveCourse } from "./types";
import { CoursePicker } from "./in-live/new-session/CoursePicker";
import { SessionTypePicker, type SessionKind } from "./in-live/new-session/SessionTypePicker";
import { SessionScheduleFields } from "./in-live/new-session/SessionScheduleFields";
import { CalendarDeliveryPicker, type CalendarChoice } from "./in-live/new-session/CalendarDeliveryPicker";
import styles from "./in-live/new-session/NewSession.module.css";

const DEFAULT_DURATION = "60";

interface InstructorScheduleFormProps {
  orgSlug: string;
  courses: LiveCourse[];
  busy: boolean;
  error: string;
  notice?: string;
  /** Devuelve `true` cuando todas las fechas quedaron programadas. */
  schedule: (event: FormEvent<HTMLFormElement>) => Promise<boolean | void>;
  onScheduled?: () => void;
  onClose?: () => void;
}

/** Formulario "Nueva sesión": curso → tipo → detalles → fechas → invitaciones. */
export function InstructorScheduleForm({
  orgSlug, courses, busy, error, notice, schedule, onScheduled, onClose,
}: InstructorScheduleFormProps) {
  const { t } = useTranslation("instructor");
  const { disableHeavy } = useMotionSafe();
  const [courseId, setCourseId] = useState("");
  const [sessionType, setSessionType] = useState<SessionKind>("meeting");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [duration, setDuration] = useState(DEFAULT_DURATION);
  const [calendar, setCalendar] = useState<CalendarChoice | undefined>();
  const [dateIds, setDateIds] = useState([0]);
  const nextDateId = useRef(1);

  const guide = useSWR<CourseSchedulingGuide>(courseId
    ? `/api/${encodeURIComponent(orgSlug)}/instructor/courses/${courseId}/scheduling` : null,
    async (url: string) => courseSchedulingGuideSchema.parse(await liveFetch(url)));
  const currentGuide = guide.data?.courseId === courseId ? guide.data : undefined;
  const standard = currentGuide?.kind === "standard" && !guide.error;
  const showSessionFields = !courseId || standard;

  function resetFields() {
    setCourseId("");
    setSessionType("meeting");
    setTitle("");
    setDescription("");
    setDuration(DEFAULT_DURATION);
    setCalendar(undefined);
    setDateIds([0]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    if (!standard || busy) {
      event.preventDefault();
      return;
    }
    const scheduled = await schedule(event);
    if (scheduled === true) onScheduled?.();
  }

  return (
    <form
      id="programar"
      tabIndex={-1}
      aria-labelledby="instructor-schedule"
      className={styles.form}
      onSubmit={submit}
      onReset={resetFields}
    >
      <header className={styles.header}>
        <AcademyWave still={disableHeavy} />
        <p className={styles.headerEyebrow}><Radio aria-hidden="true" /> {t("inLive.form.eyebrow", "Programar en SofLIA Hub")}</p>
        <h2 id="instructor-schedule" className={styles.headerTitle}>{t("inLive.form.title", "Nueva sesión")}</h2>
        <p className={styles.headerDescription}>
          {t("inLive.form.subtitle", "Elige el curso, el formato y las fechas. Tus alumnos recibirán el aviso en SofLIA y, si lo eliges, una invitación en su calendario.")}
        </p>
        {onClose && (
          <button type="button" className={styles.close} onClick={onClose} aria-label={t("inLive.form.close", "Cerrar")}>
            <X aria-hidden="true" />
          </button>
        )}
      </header>

      <div className={styles.content}>
        {notice && (
          <p role="status" className={cn(styles.message, styles.messageSuccess)}>
            <CheckCircle2 aria-hidden="true" /> {notice}
          </p>
        )}
        {error && (
          <p role="alert" className={cn(styles.message, styles.messageError)}>
            <AlertCircle aria-hidden="true" /> {error}
          </p>
        )}

        <FormSection step={1} title={t("inLive.form.course", "Curso")} hint={t("inLive.form.courseHint", "La sesión se vincula al curso y hereda su imagen.")}>
          {courses.length ? (
            <CoursePicker courses={courses} value={courseId} disabled={busy} onChange={setCourseId} />
          ) : (
            <p className={cn(styles.message, styles.messageInfo)}>
              {t("inLive.form.noCourses", "Todavía no tienes cursos disponibles para programar una sesión.")}
            </p>
          )}
          {courseId && !currentGuide && !guide.error && (
            <p role="status" className={cn(styles.message, styles.messageInfo)}>
              {t("hybridScheduling.loading", "Comprobando cómo programar este curso…")}
            </p>
          )}
          {guide.error && (
            <div role="alert" className={cn(styles.message, styles.messageError)}>
              <AlertCircle aria-hidden="true" />
              <span>{t("hybridScheduling.loadError", "No se pudo comprobar la programación. Actualiza el estado antes de continuar.")}</span>
              <button type="button" className={styles.messageAction} onClick={() => void guide.mutate()}>
                {t("hybridScheduling.refresh", "Actualizar estado")}
              </button>
            </div>
          )}
          {!guide.error && currentGuide?.kind === "hybrid" && <CourseSchedulingGuidance orgSlug={orgSlug} guide={currentGuide} />}
        </FormSection>

        {showSessionFields && (
          <>
            <FormSection step={2} title={t("inLive.form.type", "Tipo de sesión")}>
              <SessionTypePicker value={sessionType} onChange={setSessionType} />
            </FormSection>

            <FormSection step={3} title={t("inLive.form.details", "Detalles")}>
              <label className={styles.field}>
                <span className={styles.fieldRow}>
                  {t("inLive.form.titleLabel", "Título")}
                  <span className={styles.counter} aria-hidden="true">{title.length}/{LIVE_SESSION_TITLE_MAX_LENGTH}</span>
                </span>
                <input
                  name="title" className={styles.input} maxLength={LIVE_SESSION_TITLE_MAX_LENGTH} required disabled={busy}
                  value={title} onChange={(event) => setTitle(event.target.value)}
                  placeholder={t("inLive.form.titlePlaceholder", "Ej. Sesión de dudas: módulo 2")}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldRow}>
                  {t("inLive.form.description", "Descripción")}
                  <span className={styles.counter} aria-hidden="true">{description.length}/{LIVE_SESSION_DESCRIPTION_MAX_LENGTH}</span>
                </span>
                <textarea
                  name="description" className={styles.input} maxLength={LIVE_SESSION_DESCRIPTION_MAX_LENGTH} rows={3} disabled={busy}
                  value={description} onChange={(event) => setDescription(event.target.value)}
                  placeholder={t("inLive.form.descriptionPlaceholder", "¿Qué verán los alumnos y cómo deben prepararse?")}
                />
              </label>
            </FormSection>

            <FormSection step={4} title={t("inLive.form.schedule", "Fecha y duración")}>
              <SessionScheduleFields
                dateIds={dateIds} busy={busy} duration={duration} onDurationChange={setDuration}
                onAddDate={() => setDateIds((current) => [...current, nextDateId.current++])}
                onRemoveDate={(id) => setDateIds((current) => current.filter((item) => item !== id))}
              />
            </FormSection>

            <FormSection
              step={5} title={t("inLive.form.delivery", "Invitaciones")}
              hint={t("inLive.form.deliveryHint", "Los alumnos siempre reciben la notificación en SofLIA. Conecta un calendario para enviarles además una invitación con recordatorio.")}
            >
              <CalendarDeliveryPicker orgSlug={orgSlug} busy={busy} value={calendar} onChange={setCalendar} />
            </FormSection>
          </>
        )}
      </div>

      {showSessionFields && (
        <footer className={styles.footer}>
          <ul className={styles.summary} aria-label={t("inLive.form.summary", "Resumen")}>
            <li>{sessionType === "webinar" ? t("inLive.form.webinar", "Webinar") : t("inLive.form.meeting", "Reunión")}</li>
            <li>{t("inLive.form.datesCount", { count: dateIds.length, defaultValue: "{{count}} fecha(s)" })}</li>
            <li>{t("inLive.card.minutes", { count: Number(duration) || 0, defaultValue: "{{count}} min" })}</li>
          </ul>
          <button type="submit" className={styles.submit} disabled={busy || !courses.length || !standard}>
            {busy ? <span className={styles.spinner} aria-hidden="true" /> : <CalendarPlus aria-hidden="true" />}
            {busy ? t("inLive.form.submitting", "Programando…") : t("inLive.form.submit", "Programar sesión en SofLIA Hub")}
          </button>
        </footer>
      )}
    </form>
  );
}

function FormSection({ step, title, hint, children }: { step: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <div className={styles.sectionHeader}>
        <span className={styles.step} aria-hidden="true">{step}</span>
        <div>
          <h3 className={styles.sectionTitle}>{title}</h3>
          {hint && <p className={styles.sectionHint}>{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
