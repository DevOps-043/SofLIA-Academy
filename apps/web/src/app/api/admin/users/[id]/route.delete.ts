
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { AdminUsersService } from '@/features/admin/services/adminUsers.service'
import { apiError } from '@/lib/api/errors'
import { requireAdmin } from '@/lib/auth/requireAdmin'
import { logger } from '@/lib/logger'

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth

  const { id: userId } = await params
  if (!z.string().uuid().safeParse(userId).success) {
    return apiError('INVALID_USER_ID', 'El identificador de usuario no es válido.', 400)
  }
  if (auth.userId === userId) {
    return apiError('FORBIDDEN', 'Solicita la baja de tu propia cuenta desde privacidad.', 403)
  }

  try {
    const status = await AdminUsersService.deleteUser(userId, auth.userId)

    if (status === 'not_found') {
      return apiError('USER_NOT_FOUND', 'La cuenta ya no figura en el directorio.', 404)
    }
    if (status === 'completed') {
      return NextResponse.json({
        success: true,
        status,
        message: 'La baja de la cuenta ya se completó.',
      })
    }

    return NextResponse.json({
      success: true,
      status,
      message: 'La solicitud de baja quedó en cola.',
    }, { status: 202 })
  } catch (error) {
    logger.error('Error al encolar la baja administrativa', error instanceof Error ? error : undefined)
    return apiError('ACCOUNT_DELETION_QUEUE_FAILED', 'No se pudo encolar la baja de la cuenta.', 500)
  }
}
