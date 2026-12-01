"use client";

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import useSWR from 'swr';
import type { HybridPublicationPackage } from '@/lib/course-import/contracts/hybrid-publication-package';
import { liveFetch } from './client';
import { HybridPublicationContent } from './HybridPublicationContent';
import live from './Live.module.css';
import panel from './InstructorPanel.module.css';
import styles from './HybridPublicationWorkspace.module.css';

const labels = { RECEIVED: 'Recibido', APPROVED: 'Aprobado', REJECTED: 'Rechazado' } as const;
type Status = keyof typeof labels;
type Review = {
  publication: HybridPublicationPackage;
  status: Status;
  canReview: boolean;
  canSchedule: boolean;
  canActivate: boolean;
  sessions: { template_id: string; session_id: string }[];
};
type Item = { publication_id: string; revision: number; title: string; status: Status };

function ScheduleTemplate({ endpoint, templateId, minutes, completed }: {
  endpoint: string; templateId: string; minutes: number; completed: () => Promise<unknown>;
}) {
  const [startsAt, setStartsAt] = useState('');
  const [requestId, setRequestId] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  async function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const time = new Date(startsAt);
    if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) {
      setError('Selecciona una fecha y hora futura.');
      return;
    }
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setSubmitting(true);
    setError('');
    try {
      await liveFetch(endpoint, { templateId, requestId: id, startsAt: time.toISOString() });
      await completed();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo programar la sesión');
    } finally { setSubmitting(false); }
  }
  return <form onSubmit={schedule} className={styles.schedule}>
    <label>
      Fecha y hora local · {minutes} min
      <input className={live.input} type="datetime-local" required value={startsAt}
        disabled={submitting || Boolean(requestId)} onChange={event => setStartsAt(event.target.value)} />
    </label>
    <button type="submit" className={live.button} disabled={submitting}>
      {submitting ? 'Programando…' : requestId ? 'Consultar o reintentar programación' : 'Programar sesión'}
    </button>
    {error && <p role="alert" className={live.error}>{error}</p>}
  </form>;
}

export function HybridPublicationWorkspace({ orgSlug }: { orgSlug: string }) {
  const base = `/api/${encodeURIComponent(orgSlug)}/business/hybrid-publications`;
  const list = useSWR<{ publications: Item[] }>(base, liveFetch);
  const [selected, setSelected] = useState<string>();
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>();
  const [confirmActivation, setConfirmActivation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const endpoint = selected ? `${base}/${selected}` : null;
  const detail = useSWR<Review>(endpoint, liveFetch);
  const review = detail.data;
  const canDecide = review?.canReview && review.status === 'RECEIVED';

  async function decide() {
    if (!endpoint || !decision || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await liveFetch(`${endpoint}/decision`, { decision });
      setDecision(undefined);
      await Promise.all([detail.mutate(), list.mutate()]);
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
      await Promise.all([detail.mutate(), list.mutate()]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo activar el taller');
    } finally { setSubmitting(false); }
  }

  return <section className={panel.sections} aria-label="Talleres híbridos">
    <header className={`${panel.hero} ${styles.hero}`}>
      <div className={panel.heroCopy}>
        <h1>Talleres híbridos</h1>
        <p>Revisa el contenido de Academy y la preparación de las sesiones en Hub.</p>
      </div>
    </header>
    {(list.error || detail.error) && <p role="alert" className={live.error}>
      {list.error?.message || detail.error?.message}
    </p>}
    {!list.data && !list.error && <p role="status" className={live.muted}>Cargando publicaciones…</p>}
    {list.data?.publications.length === 0 && <p className={`${live.panel} ${live.empty}`}>No hay publicaciones para revisar.</p>}
    {!!list.data?.publications.length && <section className={`${live.panel} ${styles.section}`} aria-label="Publicaciones">
      <h2 className={panel.heading}>Publicaciones</h2>
      <ul className={styles.stack}>
        {list.data.publications.map(item => <li key={item.publication_id}>
          <button type="button" className={styles.publication} aria-pressed={selected === item.publication_id} disabled={submitting}
            onClick={() => { setSelected(item.publication_id); setDecision(undefined); setConfirmActivation(false); setError(''); }}>
            <span>{item.title}</span>
            <span className={styles.publicationMeta}>
              <span className={live.muted}>Revisión {item.revision}</span>
              <span className={`${live.badge} ${item.status === 'REJECTED' ? live.live : ''}`}>{labels[item.status]}</span>
            </span>
          </button>
        </li>)}
      </ul>
    </section>}
    {selected && !review && !detail.error && <p role="status" className={live.muted}>Cargando revisión…</p>}
    {review && endpoint && <article className={styles.review}>
      <div className={styles.overview}>
        <header className={`${live.panel} ${styles.section}`}>
          <div className={styles.publicationMeta}>
            <span className={`${live.badge} ${review.status === 'REJECTED' ? live.live : ''}`}>{labels[review.status]}</span>
            <span className={live.muted}>Revisión {review.publication.source.revision}</span>
          </div>
          <h2 className={styles.courseTitle}>{review.publication.course.title}</h2>
          <p className={styles.description}>{review.publication.course.description}</p>
        </header>
        {(canDecide || review.canActivate) && <aside className={`${live.panel} ${styles.section}`} aria-label="Decisión de la revisión">
          <h3 className={panel.heading}>{canDecide ? 'Decisión de la revisión' : 'Publicación del curso'}</h3>
          {error && <p role="alert" className={live.error}>{error}</p>}
          {canDecide && (decision ? <div className={styles.stack} role="group" aria-label="Confirmar decisión">
            <p className={live.muted}>La decisión quedará registrada en esta revisión.</p>
            <div className={live.actions}>
              <button type="button" className={decision === 'APPROVED' ? live.button : live.secondary} disabled={submitting} onClick={() => void decide()}>
                {decision === 'APPROVED' ? 'Confirmar aprobación' : 'Confirmar rechazo'}
              </button>
              <button type="button" className={live.secondary} disabled={submitting} onClick={() => setDecision(undefined)}>Volver</button>
            </div>
          </div> : <>
            <p className={live.muted}>La decisión aplica al contenido de Academy y a la preparación de las sesiones.</p>
            <div className={live.actions}>
              <button type="button" className={live.button} onClick={() => setDecision('APPROVED')}>Aprobar</button>
              <button type="button" className={live.secondary} onClick={() => setDecision('REJECTED')}>Rechazar</button>
            </div>
          </>)}
          {review.canActivate && (confirmActivation ? <>
            <p className={live.muted}>El curso aparecerá en el catálogo de esta organización y el instructor podrá programar sus sesiones.</p>
            <div className={live.actions}>
              <button type="button" className={live.button} disabled={submitting} onClick={() => void activate()}>Confirmar activación</button>
              <button type="button" className={live.secondary} disabled={submitting} onClick={() => setConfirmActivation(false)}>Volver</button>
            </div>
          </> : <div className={live.actions}>
            <button type="button" className={live.button} onClick={() => setConfirmActivation(true)}>Activar curso</button>
          </div>)}
        </aside>}
      </div>
      <HybridPublicationContent key={selected} publication={review.publication} sessionAction={(sessionId, minutes) => {
        const scheduled = review.sessions.find(item => item.template_id === sessionId);
        if (scheduled) return <Link className={styles.sessionLink} href={`/${orgSlug}/instructor/in-live/${scheduled.session_id}`}>Ver sesión programada</Link>;
        return review.canSchedule ? <ScheduleTemplate endpoint={`${endpoint}/schedule`} templateId={sessionId} minutes={minutes} completed={detail.mutate} /> : null;
      }} />
    </article>}
  </section>;
}
