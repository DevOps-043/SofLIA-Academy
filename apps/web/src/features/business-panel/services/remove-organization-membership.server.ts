
import 'server-only'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiError } from '@/lib/api/errors'
import { logger } from '@/lib/logger'
import { createAdminClient } from '@/lib/supabase/admin'

const membershipIds = z.object({
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
})

export async function removeOrganizationMembership(
  actorId: string,
  organizationId: string,
  userId: string,
) {
  if (!membershipIds.safeParse({ organizationId, userId }).success) {
    return apiError('INVALID_MEMBERSHIP_ID', 'El identificador de membresía no es válido.', 400)
  }

  const { data, error } = await createAdminClient().rpc('remove_organization_membership', {
    p_actor_id: actorId,
    p_organization_id: organizationId,
    p_user_id: userId,
  })

  if (data === 'OK' && !error) {
    return NextResponse.json({ success: true, message: 'Se retiró al miembro de la empresa.' })
  }
  if (data === 'FORBIDDEN') {
    return apiError('FORBIDDEN', 'No tienes permiso para expulsar a este miembro.', 403)
  }
  if (data === 'MEMBER_NOT_FOUND') {
    return apiError('MEMBER_NOT_FOUND', 'El miembro no pertenece a esta empresa.', 404)
  }
  if (data === 'LAST_ACTIVE_OWNER' || (error?.code === '23514' && error.message === 'LAST_ACTIVE_OWNER')) {
    return apiError('LAST_ACTIVE_OWNER', 'Transfiere el rol del último propietario activo antes de expulsarlo.', 409)
  }

  logger.error('Error al quitar la membresía de la empresa', undefined, { code: error?.code })
  return apiError('MEMBERSHIP_REMOVAL_FAILED', 'No se pudo retirar al miembro de la empresa.', 500)
}
