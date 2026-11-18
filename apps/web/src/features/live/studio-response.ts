import type { z } from 'zod';
import type { studioResponseSchema } from './live-studio.contract';

/** Cada ampliación se confirma por separado; los clientes strict conservan su forma. */
export function projectStudioResponse(response: z.infer<typeof studioResponseSchema>, participation: boolean, rooms = false) {
  if (!response.snapshot) return response;
  let snapshot = response.snapshot;
  if (rooms) snapshot = { ...snapshot, rooms_version: 1 };
  else {
    const { room_activity, ...state } = snapshot.state;
    const { rooms_version, ...previous } = snapshot;
    void room_activity; void rooms_version;
    snapshot = {
      ...previous,
      state: {
        ...state,
        practices: state.practices.map(({ collaboration, ...practice }) => { void collaboration; return practice; }),
        rooms: state.rooms.map(room => ({ ...room, user_ids: snapshot.can_manage ? room.user_ids : room.user_ids.filter(user => user === snapshot.user_id) })),
      },
    };
  }
  if (participation) return { ...response, snapshot: { ...snapshot, participation_version: 1 as const } };
  const { reaction_events, participation: ledger, moderation, ...state } = snapshot.state;
  const { message_interval_seconds, ...legacyModeration } = moderation;
  const { participation_version, ...previous } = snapshot;
  void reaction_events; void ledger; void message_interval_seconds; void participation_version;
  return { ...response, snapshot: { ...previous, state: { ...state, moderation: legacyModeration } } };
}
