import 'server-only';
import type { LiveContext } from '../server';
import { LiveError } from '../errors';
import {
  AUDIENCE_PAGE_SIZE,
  audienceDirectorySchema,
  audienceMembersSchema,
  audienceUpdateSchema,
  type AudienceQuery,
} from '../session-audience.contract';

const KNOWN_FAILURES: Record<string, [number, string]> = {
  LIVE_NOT_FOUND: [404, 'No se encontró la sesión.'],
  LIVE_FORBIDDEN: [403, 'Solo el instructor asignado o un administrador de la organización pueden gestionar los participantes.'],
  AUDIENCE_CLOSED: [409, 'La sesión ya está cerrada.'],
  AUDIENCE_CONFLICT: [409, 'Los permisos cambiaron. Actualiza la lista antes de guardar.'],
  AUDIENCE_INVALID: [400, 'Algunos usuarios o equipos ya no están disponibles en esta organización.'],
};
const INCOMPATIBLE = 'Academy devolvió una lista de participantes incompatible.';

function checkAudienceError(error: { message: string } | null) {
  if (!error) return;
  const known = Object.hasOwn(KNOWN_FAILURES, error.message);
  const [status, message] = known ? KNOWN_FAILURES[error.message] : [503, 'No se pudieron consultar o guardar los participantes.'] as const;
  throw new LiveError(status, message, known ? error.message : undefined);
}

function rpcArgs(context: LiveContext, sessionId: string, query: AudienceQuery) {
  return { p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_query: query.q, p_offset: query.page * AUDIENCE_PAGE_SIZE };
}

/** Configuración guardada y directorio paginado para elegir usuarios y equipos. */
export async function readSessionAudience(context: LiveContext, sessionId: string, query: AudienceQuery) {
  const result = await context.db.rpc('live_read_session_audience', rpcArgs(context, sessionId, query));
  checkAudienceError(result.error);
  const directory = audienceDirectorySchema.safeParse(result.data);
  if (!directory.success) throw new LiveError(503, INCOMPATIBLE);
  return directory.data;
}

/** Personas con acceso efectivo según la configuración guardada. */
export async function readSessionAudienceMembers(context: LiveContext, sessionId: string, query: AudienceQuery) {
  const result = await context.db.rpc('live_session_audience_members', rpcArgs(context, sessionId, query));
  checkAudienceError(result.error);
  const members = audienceMembersSchema.safeParse(result.data);
  if (!members.success) throw new LiveError(503, INCOMPATIBLE);
  return members.data;
}

/** Guarda el acceso con control optimista de versión; devuelve la nueva revisión. */
export async function saveSessionAudience(context: LiveContext, sessionId: string, body: unknown) {
  const input = audienceUpdateSchema.parse(body);
  const result = await context.db.rpc('live_save_session_audience', {
    p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_revision: input.revision, p_mode: input.mode,
    p_users: [...input.user_ids].sort(), p_teams: [...input.team_ids].sort(),
  });
  checkAudienceError(result.error);
  return { revision: result.data };
}
