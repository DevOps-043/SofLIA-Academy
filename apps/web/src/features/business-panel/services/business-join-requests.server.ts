import { readAllSupabasePages } from '@/lib/api/pagination'
import type { createClient } from '@/lib/supabase/server'

export function listPendingBusinessJoinRequests(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
) {
  return readAllSupabasePages((from, to) => supabase
    .from('organization_join_requests')
    .select(`
      id, status, message, job_title, created_at, updated_at,
      user:users!organization_join_requests_user_id_fkey(
        id, first_name, last_name, email, username, profile_picture_url
      )
    `)
    .eq('organization_id', organizationId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, to))
}
