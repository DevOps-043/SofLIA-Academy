"use client";

import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import type { CourseSchedulingGuide } from './scheduling-guide.contract';
import styles from './Live.module.css';

export function CourseSchedulingGuidance({ orgSlug, guide }: {
  orgSlug: string; guide: Extract<CourseSchedulingGuide, { kind: 'hybrid' }>;
}) {
  const { t, i18n } = useTranslation('instructor');
  const workspace = `/${encodeURIComponent(orgSlug)}/instructor/hybrid${guide.publicationId ? `?publication=${guide.publicationId}` : ''}`;
  const status = {
    scheduled: t('hybridScheduling.status.scheduled', 'Programada'), live: t('hybridScheduling.status.live', 'En vivo'),
    ended: t('hybridScheduling.status.ended', 'Finalizada'), cancelled: t('hybridScheduling.status.cancelled', 'Cancelada'),
  };
  const date = (value: string) => new Intl.DateTimeFormat(i18n?.language || 'es', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(value));
  return <section className={styles.panel} aria-label={t('hybridScheduling.heading', 'Programación del taller híbrido')}>
    <h3>{t('hybridScheduling.heading', 'Programación del taller híbrido')}</h3>
    <p>{t('hybridScheduling.explanation', 'Elige una plantilla aprobada o abre la sesión ya vinculada.')}</p>
    {!guide.enabled ? <p role="status">{t('hybridScheduling.disabled', 'La programación de talleres híbridos no está disponible. Contacta a un administrador; las sesiones vinculadas se conservan.')}</p>
      : !guide.publicationId ? <p role="status">{t('hybridScheduling.approvalRequired', 'Aún no hay una revisión aprobada. Solicita a un administrador que revise la entrega en Talleres híbridos.')}</p>
      : !guide.canSchedule && <p role="status">{t('hybridScheduling.activationRequired', 'Para programar, un administrador debe activar la revisión aprobada y asignarte el curso como instructor habilitado.')}</p>}
    {guide.enabled && <Link className={styles.secondary} href={workspace}>
      {t('hybridScheduling.openWorkshop', 'Abrir Talleres híbridos')}
    </Link>}
    {guide.templates.length > 0 && <>
      <h4>{t('hybridScheduling.templates', 'Plantillas aprobadas')}</h4>
      <ul className={styles.list}>{guide.templates.map(template => <li key={template.id}>
        <p>{template.title} · {t('hybridScheduling.minutes', '{{minutes}} min', { minutes: template.minutes })}</p>
        {template.sessionId ? <p>{t('hybridScheduling.alreadyLinked', 'Esta plantilla ya tiene una sesión vinculada. Usa la sesión existente; cambiar la fecha o revisión no crea otra.')}</p>
          : template.reservation ? <p>{t('hybridScheduling.reserved', 'Ya hay una programación reservada. Consulta o reintenta la misma solicitud en Talleres híbridos; no crees otra.')}</p> : null}
        {guide.enabled && guide.canSchedule && !template.sessionId && <Link className={styles.button} href={`${workspace}#template-${template.id}`}>
          {template.reservation ? t('hybridScheduling.consultReservation', 'Consultar programación reservada') : t('hybridScheduling.chooseTemplate', 'Programar desde esta plantilla')}
        </Link>}
      </li>)}</ul>
    </>}
    {guide.sessions.length > 0 && <>
      <h4>{t('hybridScheduling.linkedSessions', 'Sesiones ya vinculadas')}</h4>
      <ul className={styles.list}>{guide.sessions.map(session => <li key={session.id}>
        <p>{session.title} · {date(session.startsAt)} · {status[session.status]}</p>
        {(session.status === 'ended' || session.status === 'cancelled') && <p>{t('hybridScheduling.terminalSession', 'La sesión finalizada o cancelada se conserva. Para otra reunión, se necesita otra plantilla aprobada.')}</p>}
        {session.canManage ? <Link className={styles.secondary} href={`/${encodeURIComponent(orgSlug)}/instructor/in-live/${session.id}`}>
          {t('hybridScheduling.openSession', 'Ver sesión vinculada')}
        </Link> : <p>{t('hybridScheduling.otherInstructor', 'La sesión está asignada a otro instructor. Un administrador debe revisar su asignación; no programes una reunión nueva para sustituirla.')}</p>}
      </li>)}</ul>
      <p>{guide.isAdmin ? t('hybridScheduling.adminReschedule', 'Para cambiar una fecha, abre la sesión vinculada y utiliza Reprogramar si cumple los requisitos. Se conservan el aula y su preparación.')
        : t('hybridScheduling.preserveSession', 'Para cambiar la fecha de una sesión programada, solicita la reprogramación al administrador. Se conservan el aula y su preparación.')}</p>
    </>}
    {guide.hasMoreSessions && <Link href={`/${encodeURIComponent(orgSlug)}/instructor/in-live`}>
      {t('hybridScheduling.moreSessions', 'Consultar el historial de sesiones')}
    </Link>}
  </section>;
}
