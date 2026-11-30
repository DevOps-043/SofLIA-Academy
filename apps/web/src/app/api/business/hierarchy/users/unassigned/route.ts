import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { readAllSupabasePages } from '@/lib/api/pagination';
import { requireBusiness } from '@/lib/auth/requireBusiness';
import { logger } from '@/lib/utils/logger';

/**
 * GET /api/business/hierarchy/users/unassigned
 * Lista usuarios sin equipo asignado
 */
export async function GET() {
  try {
    const auth = await requireBusiness();
    if (auth instanceof NextResponse) return auth;

    const { organizationId } = auth;
    if (!organizationId) {
      return NextResponse.json(
        { success: false, error: 'No tienes una organización asignada' },
        { status: 403 }
      );
    }

    const supabase = await createClient();

    const { data: users, error } = await readAllSupabasePages(
      (from, to) => supabase
        .from('organization_users')
        .select(`
          id,
          user_id,
          role,
          status,
          team_id,
          zone_id,
          region_id,
          hierarchy_scope,
          job_title,
          users!organization_users_user_id_fkey!inner (
            id,
            username,
            email,
            display_name,
            first_name,
            last_name,
            profile_picture_url
          )
        `)
        .eq('organization_id', organizationId)
        .eq('status', 'active')
        .neq('role', 'owner')
        .is('team_id', null)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    );

    if (error) {
      logger.error('Error obteniendo usuarios sin asignar:', error);
      return NextResponse.json(
        { success: false, error: 'Error al obtener usuarios' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      users
    });
  } catch (error) {
    logger.error('Error en GET /api/business/hierarchy/users/unassigned:', error);
    return NextResponse.json(
      { success: false, error: 'Error al obtener usuarios' },
      { status: 500 }
    );
  }
}
