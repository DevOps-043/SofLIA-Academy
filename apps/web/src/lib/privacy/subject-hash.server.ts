import 'server-only'

import { createHmac } from 'crypto'

const LOCAL_TOMBSTONE_SECRET = 'local-privacy-tombstone-secret'

export function hashSubjectId(userId: string) {
  const secret = process.env.PRIVACY_TOMBSTONE_SECRET || process.env.USER_JWT_SECRET

  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('PRIVACY_TOMBSTONE_SECRET is required in production')
  }

  return createHmac('sha256', secret || LOCAL_TOMBSTONE_SECRET).update(userId).digest('hex')
}
