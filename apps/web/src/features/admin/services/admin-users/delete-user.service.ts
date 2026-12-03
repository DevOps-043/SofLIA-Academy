
import { createAdminClient } from './client'
import type { AdminUserRequestInfo } from './types'
import { hashSubjectId } from '@/lib/privacy/subject-hash.server'

type DeletionStatus = 'pending' | 'completed' | 'not_found'

export async function deleteAdminUser(
  userId: string,
  adminUserId: string,
  _requestInfo?: AdminUserRequestInfo,
): Promise<DeletionStatus> {
  if (userId === adminUserId) {
    throw new Error('Usa el flujo de privacidad para solicitar la baja de tu propia cuenta.')
  }
  const admin = createAdminClient()
  const status = await getDeletionStatus(admin, userId)
  if (status !== 'available') return status

  const { error } = await admin.from('privacy_deletion_requests').insert({
    user_id: userId,
    subject_user_id: userId,
    scheduled_deletion_at: new Date().toISOString(),
    metadata: { source: 'platform-admin', requestedBy: adminUserId },
  })
  if (!error || error.code === '23505') return 'pending'
  if (error.code === '23503') {
    // El procesador pudo retirar el perfil entre la lectura y la inserción.
    const currentStatus = await getDeletionStatus(admin, userId)
    if (currentStatus !== 'available') return currentStatus
  }
  throw error
}

async function getDeletionStatus(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
): Promise<DeletionStatus | 'available'> {
  const { data: target, error: targetError } = await admin
    .from('users').select('id').eq('id', userId).maybeSingle()
  if (targetError) throw targetError

  const { data: pending, error: pendingError } = await admin
    .from('privacy_deletion_requests')
    .select('id')
    .eq('subject_user_id', userId)
    .eq('status', 'pending')
    .maybeSingle()
  if (pendingError) throw pendingError
  if (pending) return 'pending'
  if (target) return 'available'

  const { data: completed, error: completedError } = await admin
    .from('privacy_deletion_requests')
    .select('id')
    .eq('status', 'completed')
    .contains('metadata', { subjectIdHash: hashSubjectId(userId.toLowerCase()) })
    .limit(1)
    .maybeSingle()
  if (completedError) throw completedError
  return completed ? 'completed' : 'not_found'
}
