import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireBusiness } from '@/lib/auth/requireBusiness';
import { logger } from '@/lib/utils/logger';
import { listBusinessHierarchy } from '@/features/business-panel/services/business-hierarchy-tree.server';

interface RouteContext {
  params: Promise<{ orgSlug: string }>;
}

/**
 * GET /api/[orgSlug]/business/hierarchy/full
 * Obtiene la jerarquía completa en estructura de árbol
 */
export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const { orgSlug } = await params;
    const auth = await requireBusiness({ organizationSlug: orgSlug });
    if (auth instanceof NextResponse) return auth;

    if (!auth.organizationId) {
      return NextResponse.json(
        { success: false, error: 'No tienes una organización asignada' },
        { status: 403 }
      );
    }

    const supabase = await createClient();
    const regions = await listBusinessHierarchy(supabase, auth.organizationId);
    return NextResponse.json({ success: true, regions });
  } catch (error) {
    logger.error('Error en GET /api/[orgSlug]/business/hierarchy/full:', error);
    return NextResponse.json(
      { success: false, error: 'Error al obtener la jerarquía' },
      { status: 500 }
    );
  }
}
