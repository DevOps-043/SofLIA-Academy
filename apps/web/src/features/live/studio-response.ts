import type { z } from 'zod';
import type { studioResponseSchema } from './live-studio.contract';

export type StudioCapabilities = Partial<Record<'participation' | 'preparation' | 'preparationReceipt' | 'documents' | 'rooms' | 'tutor' | 'tutorSettings' | 'clockAlarm' | 'lifecycle', boolean>>;

/** Proyecta solo las ampliaciones negociadas y reserva la preparación para el instructor. */
export function projectStudioResponse(
  response: z.infer<typeof studioResponseSchema>,
  { participation, preparation, preparationReceipt, documents, rooms, tutor, tutorSettings, clockAlarm, lifecycle }: StudioCapabilities = {},
) {
  if (!response.snapshot) return response;
  const { snapshot } = response;
  const { engine_preparation, room_activity, ...publicState } = snapshot.state;
  const { preparation_delivery, published_documents, rooms_version, tutor_replies, session_status, ...snapshotFields } = snapshot;
  void rooms_version;
  // Los Hub sin la cabecera de ajustes del tutor rechazan claves desconocidas en moderation.
  const { soflia, ...moderationWithoutTutor } = publicState.moderation;
  void soflia;
  // Igual con el aviso sonoro del reloj: un Hub anterior rechaza `clock.alarm`.
  let clock = publicState.clock;
  if (clock && !clockAlarm) { const { alarm, ...legacyClock } = clock; void alarm; clock = legacyClock; }

  let visiblePreparation = engine_preparation;
  if (engine_preparation && !documents) {
    const { documents: reservedDocuments, ...legacyPreparation } = engine_preparation;
    void reservedDocuments;
    visiblePreparation = legacyPreparation;
  }

  const visible = {
    ...snapshotFields,
    ...(preparationReceipt && snapshot.can_manage && preparation_delivery ? { preparation_delivery } : {}),
    ...(lifecycle && session_status ? { session_status } : {}),
    ...(documents ? { published_documents: published_documents || [] } : {}),
    ...(rooms ? { rooms_version: 1 as const } : {}),
    ...(tutor && tutor_replies ? { tutor_replies } : {}),
    state: {
      ...publicState,
      moderation: tutorSettings ? publicState.moderation : moderationWithoutTutor,
      clock,
      ...(preparation && snapshot.can_manage && visiblePreparation ? { engine_preparation: visiblePreparation } : {}),
      ...(rooms ? { room_activity } : {
        practices: publicState.practices.map(({ collaboration, ...practice }) => {
          void collaboration;
          return practice;
        }),
        rooms: publicState.rooms.map(room => ({
          ...room,
          user_ids: snapshot.can_manage ? room.user_ids : room.user_ids.filter(user => user === snapshot.user_id),
        })),
      }),
    },
  };
  if (participation) return { ...response, snapshot: { ...visible, participation_version: 1 as const } };
  const { reaction_events, participation: ledger, moderation, ...state } = visible.state;
  const { message_interval_seconds, ...legacyModeration } = moderation;
  const { participation_version, ...previous } = visible;
  void reaction_events; void ledger; void message_interval_seconds; void participation_version;
  return { ...response, snapshot: { ...previous, state: { ...state, moderation: legacyModeration } } };
}
