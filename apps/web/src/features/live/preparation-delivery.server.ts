import 'server-only';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import type { LiveContext } from './server';
import { LiveError } from './errors';
import { studioStateSchema, type StudioState } from './live-studio.contract';
import { preparationDeliverySchema, type PreparationDelivery } from './preparation-delivery.contract';

const unavailable: PreparationDelivery = { status: 'unavailable', prepared_at: null, source_revision: null, preparation_revision: null };

/** Solo después de liveSession: el permiso académico nunca procede del cliente. */
export async function readPreparationDelivery(context: LiveContext,
  session: { id: string; organization_id: string }, canManage: boolean, state?: StudioState,
): Promise<PreparationDelivery | undefined> {
  if (!canManage) return undefined;
  if (session.organization_id !== context.orgId) throw new LiveError(403, 'Sesión fuera de la organización');
  try {
    const result = await createAdminSupabase().from('hybrid_publication_live_sessions')
      .select('publication_id,template_id,prepared_at,source_revision,preparation_revision,live_sessions!inner(organization_id)')
      .eq('session_id', session.id).eq('live_sessions.organization_id', context.orgId).maybeSingle();
    if (result.error) return unavailable;
    if (!result.data) return undefined;
    let current = state;
    if (!current) {
      const stored = await context.db.from('live_studio_state').select('state').eq('session_id', session.id).maybeSingle();
      if (stored.error) return unavailable;
      const parsed = studioStateSchema.safeParse(stored.data?.state);
      if (stored.data && !parsed.success) return unavailable;
      current = parsed.success ? parsed.data : undefined;
    }
    const expected = `hybrid:${result.data.publication_id}:${result.data.template_id}`;
    const status = !current?.engine_preparation ? 'missing' : current.engine_revision === expected ? 'ready' : 'modified';
    const receipt = preparationDeliverySchema.safeParse({ status,
      prepared_at: result.data.prepared_at ?? null,
      source_revision: result.data.source_revision ?? null,
      preparation_revision: result.data.preparation_revision ?? null,
    });
    return receipt.success ? receipt.data : unavailable;
  } catch { return unavailable; }
}
