
import 'server-only'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiError } from '@/lib/api/errors'
import { logger } from '@/lib/logger'
import { createAdminClient } from '@/lib/supabase/admin'
import type { BusinessAuth } from '@/lib/auth/requireBusiness'

type JoinRequestError = readonly [message: string, status: number]

const joinRequestErrors: Record<string, JoinRequestError> = {
  FORBIDDEN: ['No tienes permiso para realizar esta operación.', 403],
  INVALID_FLOW: ['Tu cuenta no puede usar este flujo de ingreso.', 403],
  ALREADY_OWNS_ORG: ['Ya tienes una empresa registrada. No puedes unirte a otra.', 409],
  ORG_NOT_FOUND: ['No se encontró una empresa activa con ese código.', 404],
  ALREADY_MEMBER: ['Ya perteneces a esta empresa.', 409],
  MEMBERSHIP_SUSPENDED: ['La membresía está suspendida y requiere revisión de la empresa.', 409],
  JOIN_REQUEST_PENDING: ['Ya tienes una solicitud pendiente para esta empresa.', 409],
  JOIN_REQUEST_OTHER_PENDING: ['Ya tienes una solicitud pendiente en otra empresa.', 409],
  JOIN_REQUEST_NOT_FOUND: ['Solicitud no encontrada.', 404],
  JOIN_REQUEST_ALREADY_PROCESSED: ['Esta solicitud ya fue procesada.', 409],
  APPLICANT_UNAVAILABLE: ['El usuario solicitante no está disponible.', 409],
  INVALID_ACTION: ['La acción de revisión no es válida.', 400],
}

function joinRequestError(code: string | undefined, operation: string) {
  const failure = code && Object.hasOwn(joinRequestErrors, code) ? joinRequestErrors[code] : undefined
  if (code && failure) return apiError(code, ...failure)

  return apiError('JOIN_REQUEST_OPERATION_FAILED', operation, 500)
}

export async function submitOrganizationJoinRequest(
  userId: string,
  input: { slug: string; message?: string | null; job_title?: string | null },
) {
  const { data, error } = await createAdminClient().rpc('submit_organization_join_request', {
    p_user_id: userId,
    p_slug: input.slug,
    p_message: input.message ?? '',
    p_job_title: input.job_title ?? '',
  })

  if (error) {
    logger.error('Error al guardar la solicitud de ingreso', undefined, { code: error.code })
    return joinRequestError(undefined, 'Error al enviar la solicitud.')
  }

  const result = data && typeof data === 'object' && !Array.isArray(data) ? data : null
  if (result?.code !== 'OK') {
    return joinRequestError(typeof result?.code === 'string' ? result.code : undefined, 'Error al enviar la solicitud.')
  }

  return NextResponse.json({
    success: true,
    message: 'Solicitud enviada exitosamente.',
    organizationName: result.organizationName,
  })
}

export async function reviewOrganizationJoinRequest(
  auth: BusinessAuth,
  requestId: string,
  action: 'approve' | 'reject',
) {
  if (!auth.isOrgAdmin || !auth.organizationId) {
    return apiError('FORBIDDEN', 'Se requiere rol de administrador o propietario.', 403)
  }

  if (!z.string().uuid().safeParse(requestId).success) {
    return apiError('INVALID_JOIN_REQUEST_ID', 'El identificador de solicitud no es válido.', 400)
  }

  const { data, error } = await createAdminClient().rpc('review_organization_join_request', {
    p_actor_id: auth.userId,
    p_organization_id: auth.organizationId,
    p_request_id: requestId,
    p_action: action,
  })

  if (error) {
    logger.error('Error al revisar la solicitud de ingreso', undefined, { code: error.code })
    return joinRequestError(undefined, 'Error al procesar la solicitud.')
  }
  if (data !== 'OK') {
    return joinRequestError(data ?? undefined, 'Error al procesar la solicitud.')
  }

  return NextResponse.json({
    success: true,
    message: action === 'approve' ? 'Solicitud aprobada.' : 'Solicitud rechazada.',
  })
}
