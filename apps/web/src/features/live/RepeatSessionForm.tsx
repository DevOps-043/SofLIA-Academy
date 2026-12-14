'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { CalendarClock, Repeat2 } from 'lucide-react';
import { z } from 'zod';
import { cn } from '@/shared/utils/cn';
import { liveDate, liveFetch } from './client';
import { LiveDateTimeField, toLiveDateTimeValue } from './components/LiveDateTimeField';
import styles from './in-live/SessionDetails.module.css';

export function RepeatSessionForm({ endpoint, orgSlug, title }: { endpoint: string; orgSlug: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [startsAt, setStartsAt] = useState('');
  const [request, setRequest] = useState<{ id: string; starts: string }>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<string>();
  const section = useRef<HTMLElement>(null);
  const fieldId = useId();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = (date: Date) => new Intl.DateTimeFormat('es-MX', { timeZoneName: 'shortOffset' })
    .formatToParts(date).find(part => part.type === 'timeZoneName')?.value ?? '';
  useEffect(() => { if (open) section.current?.focus(); }, [open, confirmed, created]);

  function review(event: FormEvent) {
    event.preventDefault();
    const time = new Date(startsAt);
    const local = Number.isFinite(time.getTime())
      ? new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString().slice(0,16) : '';
    if (!Number.isFinite(time.getTime()) || local !== startsAt || time.getTime() <= Date.now()) {
      setError('Selecciona una fecha y hora futura.'); return;
    }
    setError(''); setConfirmed(true);
  }
  async function repeat() {
    if (submitting.current) return;
    const pending = request ?? { id: crypto.randomUUID(), starts: new Date(startsAt).toISOString() };
    setRequest(pending); setBusy(true); submitting.current = true; setError('');
    try {
      const result = z.object({ session: z.object({ id: z.string().uuid() }) }).parse(await liveFetch(`${endpoint}/repeat`, {
        request_id: pending.id, starts_at: pending.starts, confirm: true,
      }));
      setCreated(result.session.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo crear la nueva impartición.');
    } finally { setBusy(false); submitting.current = false; }
  }

  if (created) return <section ref={section} tabIndex={-1} className={cn(styles.message, styles.messageSuccess, styles.repeatDone)} role="status">
    <p>Nueva impartición creada con los materiales del aula original.</p>
    <Link className={cn(styles.button, styles.buttonPrimary)} href={`/${orgSlug}/instructor/in-live/${created}`}>Ver nueva impartición</Link>
  </section>;
  if (!open) return <button type="button" className={cn(styles.button, styles.buttonPrimary, styles.repeatLaunch)} onClick={() => setOpen(true)}>
    <Repeat2 aria-hidden="true" /> Volver a impartir
  </button>;
  const alert = error && <p role="alert" className={cn(styles.message, styles.messageError)}>{error}</p>;
  return <section ref={section} tabIndex={-1} aria-label="Nueva impartición" className={cn(styles.panel, styles.repeat)}>
    <div className={styles.panelHeader}>
      <span className={styles.panelIcon} aria-hidden="true"><Repeat2 /></span>
      <h2 className={styles.panelTitle}>Volver a impartir: {title}</h2>
    </div>
    <div className={styles.panelCopy}>
      <p className={styles.panelText}>Se creará otra aula con la preparación y los materiales guardados en esta sesión. Su historial de asistencia, chat, respuestas y grabaciones comenzará vacío.</p>
      <p className={styles.panelNote}>Se conserva la configuración de acceso de la sesión original. Puedes revisar los participantes en la nueva ficha; las invitaciones y notificaciones se envían después.</p>
    </div>
    {confirmed ? <div role="group" aria-label="Confirmar nueva impartición" className={styles.repeatConfirm}>
      {alert}
      <p className={styles.repeatWhen}>
        <CalendarClock aria-hidden="true" />
        <span>{liveDate(request?.starts ?? new Date(startsAt).toISOString())} · {zone} ({offset(new Date(request?.starts ?? startsAt))}). La sesión anterior conservará su historial.</span>
      </p>
      <div className={styles.buttons}>
        <button type="button" className={cn(styles.button, styles.buttonPrimary)} disabled={busy} onClick={() => void repeat()}>
          {busy ? 'Creando impartición…' : request ? 'Consultar o reintentar la misma solicitud' : 'Confirmar nueva impartición'}
        </button>
        {!request && <button type="button" className={styles.button} onClick={() => setConfirmed(false)}>Cambiar fecha</button>}
      </div>
      {request && <p className={styles.panelNote}>Si la respuesta se perdió, este reintento recupera la misma aula. No inicies otra solicitud hasta comprobar el resultado.</p>}
    </div> : <form onSubmit={review} className={styles.repeatForm}>
      {alert}
      <div className={styles.repeatField}>
        <label htmlFor={fieldId} className={styles.fieldLabel}>Nueva fecha y hora · {zone}</label>
        <LiveDateTimeField id={fieldId} required value={startsAt} min={toLiveDateTimeValue(new Date())} onChange={setStartsAt} />
      </div>
      <div className={styles.buttons}>
        <button type="submit" className={cn(styles.button, styles.buttonPrimary)}>Continuar</button>
        <button type="button" className={styles.button} onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </form>}
  </section>;
}
