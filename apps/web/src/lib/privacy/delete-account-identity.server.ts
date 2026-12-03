
import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { logger } from '@/lib/logger'

export async function deleteAccountIdentity(userId: string) {
  const admin = createAdminClient()
  const { error: cleanupError } = await admin.rpc('erase_academy_user_data', {
    target_user_id: userId,
  })
  if (cleanupError) {
    const dependency = cleanupError.message === 'UNCLASSIFIED_USER_REFERENCE'
      ? cleanupError.details : undefined
    logger.error('La baja no superó la limpieza relacional', undefined, {
      code: cleanupError.code,
      constraint: dependency,
    })
    throw new Error(`${cleanupError.code}: ${cleanupError.message}`)
  }

  const { error: authError } = await admin.auth.admin.deleteUser(userId)
  if (authError && authError.code !== 'user_not_found' && authError.status !== 404) {
    throw new Error('AUTH_DELETE_FAILED')
  }

  const { data, error } = await admin.auth.admin.getUserById(userId)
  const missing = error && (error.code === 'user_not_found' || error.status === 404)
  if (!missing || data?.user) {
    throw new Error('AUTH_DELETE_UNVERIFIED')
  }
}
