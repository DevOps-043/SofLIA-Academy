import type { SupabaseClient } from '@supabase/supabase-js';

import { readAllSupabasePages, readSupabasePagesByIds } from '@/lib/api/pagination';
import { SELECT_COLUMNS } from '@/lib/supabase/select-types';
import type { Database } from '@/lib/supabase/types';

type TeamWithMembersCount = Record<string, unknown> & {
  id: string;
  zone_id: string;
  members_count: number;
};

type ZoneWithTeams = Record<string, unknown> & {
  id: string;
  region_id: string;
  teams_count: number;
  users_count: number;
  teams: TeamWithMembersCount[];
};

export async function listBusinessHierarchy(client: SupabaseClient<Database>, organizationId: string) {
  const [regionResult, zoneResult, teamResult] = await Promise.all([
    readAllSupabasePages((from, to) => client
      .from('organization_regions')
      .select(SELECT_COLUMNS.organization_regions)
      .eq('organization_id', organizationId)
      .eq('is_active', true)
      .order('name')
      .order('id')
      .range(from, to)),
    readAllSupabasePages((from, to) => client
      .from('organization_zones')
      .select(SELECT_COLUMNS.organization_zones)
      .eq('organization_id', organizationId)
      .eq('is_active', true)
      .order('name')
      .order('id')
      .range(from, to)),
    readAllSupabasePages((from, to) => client
      .from('organization_teams')
      .select(SELECT_COLUMNS.organization_teams)
      .eq('organization_id', organizationId)
      .eq('is_active', true)
      .order('name')
      .order('id')
      .range(from, to)),
  ]);

  if (regionResult.error) throw regionResult.error;
  if (zoneResult.error) throw zoneResult.error;
  if (teamResult.error) throw teamResult.error;

  const { data: regions } = regionResult;
  const { data: zones } = zoneResult;
  const { data: teams } = teamResult;
  const memberCounts = await countActiveHierarchyMembers(client, organizationId, 'team_id', teams.map(team => team.id));

  // Construir el árbol
  const teamsByZone = new Map<string, TeamWithMembersCount[]>();
  const zonesByRegion = new Map<string, ZoneWithTeams[]>();

  // Agrupar equipos por zona con conteo de miembros
  teams.forEach(team => {
    const zoneTeams = teamsByZone.get(team.zone_id) || [];
    zoneTeams.push({
      ...team,
      members_count: memberCounts.get(team.id) ?? 0
    });
    teamsByZone.set(team.zone_id, zoneTeams);
  });

  // Agrupar zonas por región con equipos
  zones.forEach(zone => {
    const regionZones = zonesByRegion.get(zone.region_id) || [];
    const zoneTeams = teamsByZone.get(zone.id) || [];
    regionZones.push({
      ...zone,
      teams: zoneTeams,
      teams_count: zoneTeams.length,
      users_count: zoneTeams.reduce((acc, t) => acc + (t.members_count || 0), 0)
    });
    zonesByRegion.set(zone.region_id, regionZones);
  });

  // Construir árbol final con regiones
  return regions.map(region => {
    const regionZones = zonesByRegion.get(region.id) || [];
    return {
      ...region,
      zones: regionZones,
      zones_count: regionZones.length,
      teams_count: regionZones.reduce((acc, z) => acc + (z.teams_count || 0), 0),
      users_count: regionZones.reduce((acc, z) => acc + (z.users_count || 0), 0)
    };
  });
}

export async function countActiveHierarchyMembers(
  client: SupabaseClient<Database>,
  organizationId: string,
  column: 'region_id' | 'zone_id' | 'team_id',
  groupIds: string[],
) {
  const { data, error } = await readSupabasePagesByIds(groupIds, (ids, from, to) => client
    .from('organization_users')
    .select(column)
    .eq('organization_id', organizationId)
    .eq('status', 'active')
    .in(column, ids)
    .order('id')
    .range(from, to)
    .overrideTypes<Array<Partial<Record<typeof column, string | null>>>, { merge: false }>());
  const counts = new Map<string, number>();
  // Los despliegues que carecen de las columnas de membresía anteriores muestran cero.
  if (error?.code === '42703') return counts;
  if (error) throw error;

  for (const row of data) {
    const id = row[column];
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
