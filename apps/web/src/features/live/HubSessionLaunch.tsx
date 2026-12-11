"use client";
import { useTranslation } from 'react-i18next';
import { ArrowUpRight } from 'lucide-react';
import { buildHubSessionLink } from './hub-link';
import styles from './Live.module.css';

/** Un enlace identifica el aula; la aplicación vuelve a comprobar la cuenta y el rol. */
export function HubSessionLaunch({ orgSlug, sessionId, title, compact = false }: {
  orgSlug: string; sessionId: string; title: string; compact?: boolean;
}) {
  const { t } = useTranslation('instructor');
  return <div>
    <a href={buildHubSessionLink(orgSlug, sessionId)} className={compact ? styles.secondary : styles.button}>
      {t('hubLaunch.open', { defaultValue: 'Abrir Soflia Hub' })} <ArrowUpRight size={16} />
    </a>
    <details className={styles.muted} style={{ marginTop: 12 }}>
      <summary>{t('hubLaunch.help', { defaultValue: '¿Hub no se abrió o solicita iniciar sesión?' })}</summary>
      <p>{t('hubLaunch.account', { defaultValue: 'Permite que el navegador abra Soflia Hub. Si la aplicación solicita acceso, inicia sesión con tu misma cuenta de SofLIA Academy; la sesión se retomará después.' })}</p>
      <p>{t('hubLaunch.agenda', { organization: orgSlug, title,
        defaultValue: 'También puedes abrir Hub, entrar en Sesiones y buscar «{{title}}» en la organización «{{organization}}». Selecciona Preparar aula o Entrar según tu rol.' })}</p>
      <p>{t('hubLaunch.access', { defaultValue: 'Si la sesión no aparece o se deniega el acceso, comprueba tu cuenta y solicita a un administrador que revise la asignación. Abrir el enlace no cambia tus permisos.' })}</p>
    </details>
  </div>;
}
