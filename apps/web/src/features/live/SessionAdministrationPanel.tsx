"use client";
import { useState } from 'react';
import useSWR from 'swr';
import { useTranslation } from 'react-i18next';
import { liveFetch } from './client';
import { sessionLocalInstant, type SessionAdministration } from './session-administration.contract';
import { Pagination } from './Pagination';
import styles from './Live.module.css';

type Pending = { action: 'reassign'; expected_revision: number; instructor_id: string; before: string; after: string }
  | { action: 'reschedule'; expected_revision: number; starts_at: string; time_zone: string; before: string; after: string };
export function SessionAdministrationPanel({ endpoint, onSaved }: { endpoint: string; onSaved: () => Promise<unknown> }) {
  const { t } = useTranslation('instructor');
  const [page, setPage] = useState(0);
  const { data, error, mutate } = useSWR<SessionAdministration>(`${endpoint}/administration?page=${page}`, liveFetch);
  const [target, setTarget] = useState('');
  const [local, setLocal] = useState('');
  const [zone, setZone] = useState('America/Mexico_City');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const date = (value: string, timeZone = zone) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(value));
  async function reload() {
    setPending(null); setFailure(''); setNotice('');
    try { await Promise.all([mutate(), onSaved()]); }
    catch (error) { setFailure(error instanceof Error ? error.message : t('sessionAdmin.failed')); }
  }
  async function confirm() {
    if (!pending || busy) return;
    setBusy(true); setFailure(''); setNotice('');
    const body = pending.action === 'reassign'
      ? { action: pending.action, expected_revision: pending.expected_revision, instructor_id: pending.instructor_id }
      : { action: pending.action, expected_revision: pending.expected_revision, starts_at: pending.starts_at, time_zone: pending.time_zone };
    try {
      await liveFetch(endpoint + '/administration', body, 'PATCH');
      setPending(null); setTarget(''); setLocal(''); setNotice(t('sessionAdmin.saved'));
      await Promise.all([mutate(), onSaved()]);
    } catch (error) { setFailure(error instanceof Error ? error.message : t('sessionAdmin.failed')); }
    finally { setBusy(false); }
  }
  function prepareDate() {
    if (!data) return;
    setFailure(''); setNotice('');
    try {
      const instant = sessionLocalInstant(local, zone);
      if (Date.parse(instant) <= Date.now()) throw new Error('past');
      setPending({ action: 'reschedule', expected_revision: data.revision, starts_at: instant, time_zone: zone,
        before: date(data.starts_at), after: date(instant) });
    } catch { setFailure(t('sessionAdmin.invalidDate')); }
  }
  return <section className={styles.panel} aria-labelledby="session-administration">
    <h2 id="session-administration" className={styles.sectionTitle}>{t('sessionAdmin.title')}</h2>
    <p className={styles.muted}>{t('sessionAdmin.independent')}</p>
    {(error || failure) && <p role="alert" className={styles.error}>{failure || error?.message}</p>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {!data && !error && <p role="status">{t('sessionAdmin.loading')}</p>}
    <button type="button" className={styles.secondary} disabled={busy} onClick={() => void reload()}>{t('sessionAdmin.reload')}</button>
    {data && <>
      <p>{t('sessionAdmin.courseInstructor')}: {data.course_instructor_name}</p>
      <p>{t('sessionAdmin.sessionInstructor')}: {data.session_instructor_name}</p>
      <p>{t('sessionAdmin.currentTime')}: {date(data.starts_at)} · {zone} · {data.duration_minutes} min</p>
      {data.blocked_reason ? <p role="status">{t(`sessionAdmin.blocked.${data.blocked_reason}`)}</p> : <>
        <form onSubmit={event => {
          event.preventDefault();
          const instructor = data.instructors.find(item => item.user_id === target);
          if (!instructor) return;
          setFailure(''); setNotice('');
          setPending({ action: 'reassign', expected_revision: data.revision, instructor_id: target,
            before: data.session_instructor_name, after: instructor.name });
        }}>
          <label htmlFor="session-new-instructor">{t('sessionAdmin.chooseInstructor')}</label>
          <select id="session-new-instructor" className={styles.input} required disabled={busy || !!pending} value={target} onChange={event => setTarget(event.target.value)}>
            <option value="">{t('sessionAdmin.chooseInstructor')}</option>
            {data.instructors.map(item => <option key={item.user_id} value={item.user_id} disabled={item.user_id === data.instructor_id}>{item.name}</option>)}
          </select>
          <Pagination page={page} total={data.instructor_total} pageSize={50} onChange={value => { setTarget(''); setPage(value); }} label={t('sessionAdmin.instructorPages')} />
          <button className={styles.secondary} disabled={busy || !!pending || !target}>{t('sessionAdmin.reassign')}</button>
        </form>
        <form onSubmit={event => { event.preventDefault(); prepareDate(); }}>
          <label htmlFor="session-new-date">{t('sessionAdmin.newDate')}</label>
          <input id="session-new-date" type="datetime-local" required value={local} disabled={busy || !!pending} className={styles.input} onChange={event => setLocal(event.target.value)} />
          <label htmlFor="session-time-zone">{t('sessionAdmin.zone')}</label>
          <select id="session-time-zone" value={zone} disabled={busy || !!pending} className={styles.input} onChange={event => setZone(event.target.value)}>
            {[...new Set(['America/Mexico_City', 'UTC', Intl.DateTimeFormat().resolvedOptions().timeZone])].map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <button className={styles.secondary} disabled={busy || !!pending || !local}>{t('sessionAdmin.reschedule')}</button>
        </form>
      </>}
      {pending && <div role="group" aria-label={t('sessionAdmin.confirmation')}>
        <p>{t(pending.action === 'reassign' ? 'sessionAdmin.reassign' : 'sessionAdmin.reschedule')}: {pending.before} → {pending.after}{pending.action === 'reschedule' ? ` · ${pending.time_zone}` : ''}</p>
        <p>{t('sessionAdmin.preserved')}</p>
        <button className={styles.button} disabled={busy} onClick={() => void confirm()}>{t(busy ? 'sessionAdmin.saving' : 'sessionAdmin.confirm')}</button>
        <button className={styles.secondary} disabled={busy} onClick={() => setPending(null)}>{t('sessionAdmin.cancel')}</button>
      </div>}
      <h3>{t('sessionAdmin.history')}</h3>
      {!data.history.length && <p>{t('sessionAdmin.noHistory')}</p>}
      <ol>{data.history.map(item => <li key={item.id}>
        {date(item.created_at, item.time_zone)} · {item.actor_name} · {t(item.action === 'reassign' ? 'sessionAdmin.reassign' : 'sessionAdmin.reschedule')}: {item.action === 'reassign'
          ? `${item.previous_instructor_name} → ${item.instructor_name}`
          : `${date(item.previous_starts_at, item.time_zone)} → ${date(item.starts_at, item.time_zone)} · ${item.time_zone}`}
      </li>)}</ol>
    </>}
  </section>;
}
