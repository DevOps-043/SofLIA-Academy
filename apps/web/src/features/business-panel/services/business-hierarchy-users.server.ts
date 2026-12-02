import type { SupabaseClient } from '@supabase/supabase-js'
import { readAllSupabasePages } from '@/lib/api/pagination'
import type { Database } from '@/lib/supabase/types'

type HierarchyClient = SupabaseClient<Database>

export function normalizeHierarchyUserSearch(value: string | null) {
  return (value ?? '').trim().replace(/[,%*_()]/g, ' ').replace(/\s+/g, ' ').slice(0, 80)
}

function activeOrganizationProfiles(client: HierarchyClient, organizationId: string, search: string) {
  const query = client
    .from('users')
    .select(`
      id, first_name, last_name, email, profile_picture_url, username,
      memberships:organization_users!organization_users_user_id_fkey!inner()
    `)
    .eq('memberships.organization_id', organizationId)
    .eq('memberships.status', 'active')
    .order('first_name')
    .order('id')

  if (search) {
    query.or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%,username.ilike.%${search}%`)
  }
  return query
}

export function searchActiveHierarchyUsers(client: HierarchyClient, organizationId: string, search: string) {
  return activeOrganizationProfiles(client, organizationId, search).limit(100)
}

export async function listAvailableHierarchyUsers(
  client: HierarchyClient,
  organizationId: string,
  nodeId: string,
  search: string,
  includeCurrentMembers: boolean,
) {
  const { data: node, error: nodeError } = await client
    .from('organization_nodes')
    .select('id')
    .eq('id', nodeId)
    .eq('organization_id', organizationId)
    .maybeSingle()
  if (nodeError) throw nodeError
  if (!node) return null

  const [profiles, members] = await Promise.all([
    readAllSupabasePages((from, to) => activeOrganizationProfiles(client, organizationId, search).range(from, to)),
    includeCurrentMembers
      ? { data: [], error: null }
      : readAllSupabasePages((from, to) => client
        .from('organization_node_users')
        .select('user_id')
        .eq('node_id', node.id)
        .order('id')
        .range(from, to)),
  ])
  if (profiles.error) throw profiles.error
  if (members.error) throw members.error

  const excluded = new Set(members.data.map(row => row.user_id))
  return profiles.data.filter(profile => !excluded.has(profile.id))
}
