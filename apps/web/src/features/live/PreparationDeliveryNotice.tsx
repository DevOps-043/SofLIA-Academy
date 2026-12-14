import { useTranslation } from 'react-i18next';
import type { PreparationDelivery } from './preparation-delivery.contract';

export function PreparationDeliveryNotice({ delivery, refresh }: { delivery?: PreparationDelivery; refresh?: () => void }) {
  const { t } = useTranslation('instructor');
  if (!delivery) return null;
  const messages = {
    ready: 'Preparación automática disponible en esta sesión.',
    missing: 'No se encontró la preparación de esta sesión. Actualiza antes de continuar y solicita revisión si persiste. No programes otra reunión.',
    modified: 'La preparación del aula fue modificada. Se conserva el contenido actual; no se vuelve a importar automáticamente.',
    unavailable: 'No se pudo comprobar la preparación automática. Actualiza la ficha para reintentar.',
  };
  return <section aria-label={t('preparationDelivery.label', { defaultValue: 'Carga automática de preparación' })}>
    <p role={['missing', 'unavailable'].includes(delivery.status) ? 'alert' : 'status'}>
      {t(`preparationDelivery.${delivery.status}`, { defaultValue: messages[delivery.status] })}
    </p>
    {delivery.source_revision && <p>{t('preparationDelivery.revisions', { defaultValue: 'Publicación {{source}} · preparación {{preparation}}', source: delivery.source_revision, preparation: delivery.preparation_revision ?? '—' })}</p>}
    {delivery.prepared_at ? <p>{t('preparationDelivery.received', { defaultValue: 'Carga confirmada: {{date}}', date: new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23', timeZone: 'America/Mexico_City' }).format(new Date(delivery.prepared_at)) + ' · CDMX' })}</p>
      : delivery.status !== 'unavailable' && <p>{t('preparationDelivery.noDate', { defaultValue: 'Sin acuse temporal registrado; no se infiere una fecha histórica.' })}</p>}
    {refresh && ['missing', 'unavailable'].includes(delivery.status) && <button type="button" onClick={refresh}>{t('preparationDelivery.refresh', { defaultValue: 'Actualizar preparación' })}</button>}
  </section>;
}
