import 'server-only';
import type { LiveContext } from '../server';
import type { RerunAudience } from '../session-rerun.contract';
import { logger } from '@/lib/utils/logger';

export type AudienceOutcome = { audience: 'copied' | 'organization' | 'course' | 'failed'; dropped: number };
type SavedAudience = { mode: 'course' | 'organization' | 'selected'; users: string[]; teams: string[] };

const FAILED: AudienceOutcome = { audience: 'failed', dropped: 0 };

/** Usuarios activos y no bloqueados, y equipos existentes de la organización. */
async function currentMembers(context: LiveContext, userIds: string[], teamIds: string[]) {
  let users: string[] = [];
  let teams: string[] = [];
  if (userIds.length) {
    const members = await context.db.from('organization_users').select('user_id')
      .eq('organization_id', context.orgId).eq('status', 'active').in('user_id', userIds);
    const accounts = await context.db.from('users').select('id,is_banned').in('id', userIds);
    if (members.error || accounts.error) return null;
    const active = new Set((members.data ?? []).map(row => row.user_id));
    const allowed = new Set((accounts.data ?? []).filter(row => row.is_banned !== true).map(row => row.id));
    users = userIds.filter(id => active.has(id) && allowed.has(id));
  }
  if (teamIds.length) {
    const nodes = await context.db.from('organization_nodes').select('id')
      .eq('organization_id', context.orgId).eq('type', 'team').in('id', teamIds);
    if (nodes.error) return null;
    const existing = new Set((nodes.data ?? []).map(row => row.id));
    teams = teamIds.filter(id => existing.has(id));
  }
  return { users, teams };
}

async function save(context: LiveContext, sessionId: string, audience: SavedAudience) {
  const result = await context.db.rpc('live_save_session_audience', {
    p_org: context.orgId, p_user: context.userId, p_session: sessionId, p_revision: 0, p_mode: audience.mode,
    p_users: [...audience.users].sort(), p_teams: [...audience.teams].sort(),
  });
  if (result.error) logger.warn('No se guardó el acceso de la nueva edición', { sessionId, reason: result.error.message });
  return !result.error;
}

/**
 * Define quién entra a la nueva edición antes de enviar los avisos (sus destinatarios dependen del
 * acceso). Al copiar se descartan usuarios inactivos o bloqueados y equipos eliminados. Es
 * idempotente: si la edición ya tiene acceso (reintento) no lo vuelve a escribir.
 */
export async function applyRerunAudience(
  context: LiveContext, sourceId: string, targetId: string, choice: RerunAudience,
): Promise<AudienceOutcome> {
  if (choice === 'course') return { audience: 'course', dropped: 0 };
  const existing = await context.db.from('live_session_audiences').select('mode').eq('session_id', targetId).maybeSingle();
  if (existing.error) return FAILED;
  if (choice === 'organization') {
    if (existing.data) return { audience: 'organization', dropped: 0 };
    return await save(context, targetId, { mode: 'organization', users: [], teams: [] })
      ? { audience: 'organization', dropped: 0 } : FAILED;
  }

  const source = await context.db.from('live_session_audiences').select('mode,user_ids,team_ids').eq('session_id', sourceId).maybeSingle();
  if (source.error) return FAILED;
  if (!source.data || source.data.mode === 'course') return { audience: 'course', dropped: 0 };
  if (existing.data) return { audience: 'copied', dropped: 0 };
  const { mode, user_ids: userIds, team_ids: teamIds } = source.data;
  const current = await currentMembers(context, userIds, teamIds);
  if (!current) return FAILED;
  if (!await save(context, targetId, { mode, ...current })) return FAILED;
  return { audience: 'copied', dropped: userIds.length - current.users.length + teamIds.length - current.teams.length };
}
