"use client";

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import type { HybridPublicationPackage } from '@/lib/course-import/contracts/hybrid-publication-package';
import { liveDate, liveFetch } from './client';
import { LIVE_SESSION_TITLE_MAX_LENGTH } from './schemas';
import styles from './Live.module.css';
import inLive from './in-live/InLive.module.css';
import workspace from '@/features/instructor/workspace/Workspace.module.css';
import { PanelHero } from '@/features/instructor/workspace/PanelHero';
import { Radio } from 'lucide-react';
import { courseSchedulingGuideSchema, SCHEDULING_SLOT_TAKEN, type CourseSchedulingGuide, type SchedulingReservation } from './scheduling-guide.contract';
import { useTranslation } from 'react-i18next';

const labels = { RECEIVED: 'Recibido', APPROVED: 'Aprobado', REJECTED: 'Rechazado' } as const;
type Status = keyof typeof labels;
type Review = {
  publication: HybridPublicationPackage;
  status: Status;
  canReview: boolean;
  canSchedule: boolean;
  canActivate: boolean;
  courseId: string | null;
};
type Item = { publication_id: string; revision: number; title: string; status: Status };

function ScheduleTemplate({ endpoint, templateId, templateTitle, minutes, completed, reservation }: {
  endpoint: string; templateId: string; templateTitle: string; minutes: number; completed: () => Promise<unknown>;
  reservation?: SchedulingReservation | null;
}) {
  const { t } = useTranslation('instructor');
  const [startsAt, setStartsAt] = useState(() => {
    if (!reservation) return '';
    const date = new Date(reservation.startsAt);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);
  });
  const [title, setTitle] = useState('');
  const [titleLocked, setTitleLocked] = useState(false);
  const [requestId, setRequestId] = useState<string | undefined>(reservation?.requestId);
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const needsTitle = templateTitle.length > LIVE_SESSION_TITLE_MAX_LENGTH;
  async function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || reservation?.canResume === false) return;
    const trimmedTitle = title.trim();
    if (needsTitle && (!trimmedTitle || trimmedTitle.length > LIVE_SESSION_TITLE_MAX_LENGTH)) {
      setError(`Escribe un título de hasta ${LIVE_SESSION_TITLE_MAX_LENGTH} caracteres para el aula.`);
      return;
    }
    const time = new Date(reservation?.startsAt ?? startsAt);
    if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) {
      setError('Selecciona una fecha y hora futura.');
      return;
    }
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setSubmitting(true);
    submittingRef.current = true;
    setTitleLocked(true);
    setError('');
    try {
      await liveFetch(endpoint, {
        templateId, requestId: id, startsAt: time.toISOString(), ...(needsTitle ? { title: trimmedTitle } : {}),
      });
      await completed();
      setRequestId(undefined);
      setStartsAt('');
      setTitle('');
      setTitleLocked(false);
    } catch (failure) {
      if (failure instanceof Error && failure.cause === SCHEDULING_SLOT_TAKEN) {
        setRequestId(undefined);
        setTitleLocked(false);
      }
      setError(failure instanceof Error ? failure.message : 'No se pudo programar la sesión');
    } finally { setSubmitting(false); submittingRef.current = false; }
  }
  if (reservation?.canResume === false) return <p role="status">{t('hybridScheduling.cannotResume', 'La reserva pertenece a otro instructor o revisión. Un administrador debe conciliarla antes de continuar; no se creará otra reunión.')}</p>;
  if (reservation && Date.parse(reservation.startsAt) <= Date.now()) return <p role="status">{t('hybridScheduling.reservationExpired', 'La fecha reservada ya pasó. Solicita a un administrador que concilie esta programación antes de continuar; no crees otra reunión.')}</p>;
  return <form onSubmit={schedule} className={styles.toolbar}>
    <p className={styles.muted}>{needsTitle
      ? t('hybridReview.customTitle', 'Esta plantilla supera el límite del aula. Elige un título breve para Academy y Hub; se conserva la preparación aprobada.')
      : t('hybridReview.templateTitle', 'El título del aula en Academy y Hub se toma de esta plantilla aprobada.')}</p>
    {needsTitle && <label>
      Título del aula en Hub · máximo {LIVE_SESSION_TITLE_MAX_LENGTH} caracteres
      <input className={styles.input} required maxLength={LIVE_SESSION_TITLE_MAX_LENGTH} value={title}
        disabled={submitting || titleLocked} onChange={event => setTitle(event.target.value)} />
    </label>}
    <label>
      Fecha y hora local · {minutes} min
      <input className={styles.input} type="datetime-local" required value={startsAt}
        disabled={submitting || Boolean(requestId)} onChange={event => setStartsAt(event.target.value)} />
    </label>
    <button type="submit" className={styles.button} disabled={submitting}>
      {submitting ? 'Programando…' : requestId ? 'Consultar o reintentar programación' : 'Programar sesión'}
    </button>
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </form>;
}

export function HybridPublicationWorkspace({ orgSlug }: { orgSlug: string }) {
  const { t } = useTranslation('instructor');
  const base = `/api/${encodeURIComponent(orgSlug)}/business/hybrid-publications`;
  const list = useSWR<{ publications: Item[] }>(base, liveFetch, { shouldRetryOnError: false });
  const initial = useSearchParams()?.get('publication');
  const [selected, setSelected] = useState<string | undefined>(() =>
    initial && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(initial) ? initial : undefined);
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>();
  const [confirmActivation, setConfirmActivation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const endpoint = selected ? `${base}/${selected}` : null;
  const detail = useSWR<Review>(endpoint, liveFetch, { shouldRetryOnError: false });
  const review = detail.data;
  const guide = useSWR<CourseSchedulingGuide>(review?.courseId ? `/api/${encodeURIComponent(orgSlug)}/instructor/courses/${review.courseId}/scheduling` : null,
    async (url: string) => courseSchedulingGuideSchema.parse(await liveFetch(url)));
  const currentGuide = guide.data?.kind === 'hybrid' && guide.data.courseId === review?.courseId ? guide.data : undefined;
  useEffect(() => {
    if (review) document.getElementById(window.location.hash.slice(1))?.scrollIntoView?.();
  }, [review]);
  const lessonTitles = new Map(review?.publication.delivery.curriculum.flatMap(module =>
    module.lessons.map(lesson => [lesson.lesson_id, lesson.title] as const)));

  async function decide() {
    if (!endpoint || !decision || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await liveFetch(`${endpoint}/decision`, { decision });
      setDecision(undefined);
      await Promise.all([detail.mutate(), list.mutate(), guide.mutate()]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo registrar la decisión');
    } finally { setSubmitting(false); }
  }

  async function activate() {
    if (!endpoint || submitting || !confirmActivation) return;
    setSubmitting(true);
    setError('');
    try {
      await liveFetch(`${endpoint}/activate`, { confirm: true });
      setConfirmActivation(false);
      await Promise.all([detail.mutate(), list.mutate(), guide.mutate()]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo activar el taller');
    } finally { setSubmitting(false); }
  }

  return <section aria-label="Talleres híbridos" className={`${inLive.stack} ${workspace.legacy}`}>
    <PanelHero
      icon={Radio} titleId="hybrid-workshops-title"
      eyebrow={t('workspace.hybrid.eyebrow', 'Sesiones con plantilla aprobada')}
      title={t('workspace.hybrid.title', 'Talleres híbridos')}
      description={t('workspace.hybrid.description', 'Revisa las publicaciones aprobadas y programa sus sesiones en Soflia Hub.')}
    />
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {list.error && <div role="alert" className={styles.error}>
      <p>{list.error.message}</p>
      <button type="button" className={styles.secondary} disabled={list.isValidating}
        onClick={() => void list.mutate().catch(() => undefined)}>{t('hybridReview.retryList', 'Reintentar carga de la lista')}</button>
    </div>}
    {detail.error && <div role="alert" className={styles.error}>
      <p>{detail.error.message}</p>
      <button type="button" className={styles.secondary} disabled={detail.isValidating}
        onClick={() => void detail.mutate().catch(() => undefined)}>{t('hybridReview.retryDetail', 'Reintentar carga de la revisión')}</button>
    </div>}
    {!list.data && !list.error && <p role="status">Cargando publicaciones…</p>}
    {list.data?.publications.length === 0 && <p>No hay publicaciones para revisar.</p>}
    <ul className={styles.grid}>
      {list.data?.publications.map(item => <li key={item.publication_id} className={styles.panel}>
        <button className={styles.secondary} aria-pressed={selected === item.publication_id} disabled={submitting}
          onClick={() => { setSelected(item.publication_id); setDecision(undefined); setConfirmActivation(false); setError(''); }}>
          {item.title} · Revisión {item.revision} · {labels[item.status]}
        </button>
      </li>)}
    </ul>
    {selected && !review && !detail.error && <p role="status">Cargando revisión…</p>}
    {review && endpoint && <article className={styles.panel}>
      <h2>{review.publication.course.title}</h2>
      <p>{labels[review.status]} · Revisión {review.publication.source.revision}</p>
      <p>{review.publication.course.description}</p>
      <h3>Recorrido</h3>
      <ol>{review.publication.delivery.route.map(segment => {
        if (segment.kind === 'ASYNCHRONOUS') return <li key={segment.segment_id}>
          Academy · {segment.title} · {segment.minutes} min
          <ul>{segment.lesson_ids.map(id => <li key={id}>{lessonTitles.get(id)}</li>)}</ul>
        </li>;
        const session = review.publication.delivery.sessions.find(item => item.session_id === segment.session_id);
        return <li key={segment.session_id}>Hub · {session?.title} · {session?.minutes} min
          <ul>{session?.coverage.map(item => <li key={item.lesson_id}>{lessonTitles.get(item.lesson_id)}{item.review ? ' · repaso' : ''}</li>)}</ul>
        </li>;
      })}</ol>
      <h3>Contenido de Academy</h3>
      {review.publication.lessons.map(lesson => <details key={lesson.lesson_id}>
        <summary>{lessonTitles.get(lesson.lesson_id)} · {Math.ceil(lesson.duration_seconds / 60)} min</summary>
        <p>{lesson.summary}</p>
        <p>Video · {lesson.video.provider === 'file' ? 'Archivo privado' : lesson.video.provider === 'youtube' ? 'YouTube' : 'Vimeo'}</p>
        {lesson.activities.length > 0 && <ul aria-label="Actividades">
          {lesson.activities.map(activity => <li key={activity.id}>{activity.title}</li>)}
        </ul>}
        {lesson.attachments.length > 0 && <ul aria-label="Adjuntos">
          {lesson.attachments.map(attachment => <li key={attachment.id}>{attachment.title}</li>)}
        </ul>}
      </details>)}
      <h3>Preparación de las sesiones</h3>
      {review.canSchedule && currentGuide?.canSchedule && <p>Usa la plantilla aprobada para programar ediciones del taller en distintas fechas.</p>}
      {review.canSchedule && !currentGuide && !guide.error && <p role="status">{t('hybridScheduling.loading', 'Comprobando cómo programar este curso…')}</p>}
      {guide.error && <div role="alert" className={styles.error}>
        <p>{t('hybridScheduling.loadError', 'No se pudo comprobar la programación. Actualiza el estado antes de continuar.')}</p>
        <button className={styles.secondary} type="button" onClick={() => void Promise.all([detail.mutate(),guide.mutate()])}>{t('hybridScheduling.refresh', 'Actualizar estado')}</button>
      </div>}
      {review.publication.session_preparations.map(({ session_id, template }) => {
        const session = review.publication.delivery.sessions.find(item => item.session_id === session_id);
        const templateGuide = currentGuide?.templates.find(item => item.id === session_id);
        const reserved = templateGuide?.reservation;
        const editions = currentGuide?.sessions.filter(item => item.templateId === session_id ||
          (!item.templateId && item.id === templateGuide?.sessionId)) ?? [];
        const canSchedule = !guide.error && review.canSchedule && currentGuide?.enabled &&
          currentGuide.canSchedule && currentGuide.publicationId === selected && templateGuide;
        return <section id={`template-${session_id}`} key={session_id} className={styles.panel}>
          <p className={styles.muted}>{t('hybridReview.titleSource', 'Título de la plantilla aprobada en Architect')}</p>
          <h4>{session?.title}</h4>
          <details><summary>Ver preparación y documentos</summary>
            <ol>{template.preparation.blocks.map(block => <li key={block.id}>{block.purpose} · {block.minutes} min</li>)}</ol>
            {template.preparation.documents?.map(document => <details key={document.id}>
              <summary>{document.title}</summary>
              {document.reason && <p>{document.reason}</p>}
              {[...document.participant_sections, ...document.facilitator_sections].map((section, index) => <div key={index}>
                <strong>{section.heading}</strong>
                <p style={{ whiteSpace: 'pre-wrap' }}>{section.body}</p>
              </div>)}
            </details>)}
          </details>
          {editions.length > 0 && <ul aria-label="Ediciones del taller">
            {editions.map(edition => <li key={edition.id}>
              {edition.canManage ? <Link href={`/${orgSlug}/instructor/in-live/${edition.id}`}>{edition.title}</Link> : edition.title}
              {' · '}{liveDate(edition.startsAt)}{' · '}
              {t(`hybridScheduling.status.${edition.status}`, { defaultValue: {
                scheduled: 'Programada', live: 'En vivo', ended: 'Finalizada', cancelled: 'Cancelada',
              }[edition.status] })}
            </li>)}
          </ul>}
          {canSchedule && session && <ScheduleTemplate
            key={`${selected}:${session_id}:${reserved?.requestId ?? 'new'}`} endpoint={`${endpoint}/schedule`}
            reservation={reserved} templateId={session_id} templateTitle={session.title} minutes={template.preparation.minutes}
            completed={() => Promise.all([detail.mutate(),guide.mutate()])} />}
        </section>;
      })}
      {currentGuide?.hasMoreSessions && <Link href={`/${orgSlug}/instructor/in-live`}>
        {t('hybridScheduling.moreSessions', 'Consultar el historial de sesiones')}
      </Link>}
      {review.canReview && review.status === 'RECEIVED' && (
        decision ? <div className={styles.toolbar} role="group" aria-label="Confirmar decisión">
          <p>La decisión quedará registrada en esta revisión.</p>
          <button type="button" className={styles.button} disabled={submitting} onClick={() => void decide()}>
            {decision === 'APPROVED' ? 'Confirmar aprobación' : 'Confirmar rechazo'}
          </button>
          <button type="button" className={styles.secondary} disabled={submitting} onClick={() => setDecision(undefined)}>Volver</button>
        </div> : <div className={styles.toolbar}>
          <button type="button" className={styles.button} onClick={() => setDecision('APPROVED')}>Aprobar</button>
          <button type="button" className={styles.secondary} onClick={() => setDecision('REJECTED')}>Rechazar</button>
        </div>
      )}
      {review.canActivate && <div className={styles.toolbar}>
        {confirmActivation ? <>
          <p>El curso aparecerá en el catálogo de esta organización y el instructor podrá programar sus sesiones.</p>
          <button type="button" className={styles.button} disabled={submitting} onClick={() => void activate()}>Confirmar activación</button>
          <button type="button" className={styles.secondary} disabled={submitting} onClick={() => setConfirmActivation(false)}>Volver</button>
        </> : <button type="button" className={styles.button} onClick={() => setConfirmActivation(true)}>Activar curso</button>}
      </div>}
    </article>}
  </section>;
}
