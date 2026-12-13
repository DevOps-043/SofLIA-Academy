'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { liveDate, liveFetch } from './client';
import styles from './Live.module.css';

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

  if (created) return <section ref={section} tabIndex={-1} className={styles.notice} role="status">
    <p>Nueva impartición creada con los materiales del aula original.</p>
    <Link className={styles.button} href={`/${orgSlug}/instructor/in-live/${created}`}>Ver nueva impartición</Link>
  </section>;
  if (!open) return <button type="button" className={styles.button} onClick={() => setOpen(true)}>Volver a impartir</button>;
  return <section ref={section} tabIndex={-1} aria-label="Nueva impartición" className={styles.panel}>
    <h2>Volver a impartir: {title}</h2>
    <p>Se creará otra aula con la preparación y los materiales guardados en esta sesión. Su historial de asistencia, chat, respuestas y grabaciones comenzará vacío.</p>
    <p className={styles.muted}>Se conserva la configuración de acceso de la sesión original. Puedes revisar los participantes en la nueva ficha; las invitaciones y notificaciones se envían después.</p>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {confirmed ? <div role="group" aria-label="Confirmar nueva impartición" className={styles.toolbar}>
      <p>{liveDate(request?.starts ?? new Date(startsAt).toISOString())} · {zone} ({offset(new Date(request?.starts ?? startsAt))}). La sesión anterior conservará su historial.</p>
      <button type="button" className={styles.button} disabled={busy} onClick={() => void repeat()}>
        {busy ? 'Creando impartición…' : request ? 'Consultar o reintentar la misma solicitud' : 'Confirmar nueva impartición'}
      </button>
      {!request && <button type="button" className={styles.secondary} onClick={() => setConfirmed(false)}>Cambiar fecha</button>}
      {request && <p className={styles.muted}>Si la respuesta se perdió, este reintento recupera la misma aula. No inicies otra solicitud hasta comprobar el resultado.</p>}
    </div> : <form onSubmit={review} className={styles.toolbar}>
      <label>Nueva fecha y hora · {zone}
        <input className={styles.input} type="datetime-local" required value={startsAt} onChange={event => setStartsAt(event.target.value)} />
      </label>
      <button type="submit" className={styles.button}>Continuar</button>
      <button type="button" className={styles.secondary} onClick={() => setOpen(false)}>Cancelar</button>
    </form>}
  </section>;
}
