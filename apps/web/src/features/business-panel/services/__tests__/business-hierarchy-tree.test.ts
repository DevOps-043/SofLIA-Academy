import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

import { GET as getRegions } from '@/app/api/[orgSlug]/business/hierarchy/regions/route';
import { requireBusiness } from '@/lib/auth/requireBusiness';
import { createClient as createServerClient } from '@/lib/supabase/server';
import type { Database } from '@/lib/supabase/types';

import { listBusinessHierarchy } from '../business-hierarchy-tree.server';

vi.mock('@/lib/auth/requireBusiness', () => ({ requireBusiness: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const organizationId = 'org-1';

function setup(memberError?: string) {
  const requests: URL[] = [];
  const tables: Record<string, Array<Record<string, unknown>>> = {
    organization_regions: [{ id: 'region-1', organization_id: organizationId }],
    organization_zones: [{ id: 'zone-1', region_id: 'region-1', organization_id: organizationId }],
    organization_teams: Array.from({ length: 101 }, (_, index) => ({
      id: 'team-' + index, name: 'Equipo', zone_id: 'zone-1', organization_id: organizationId,
    })),
    organization_users: [
      ...Array.from({ length: 101 }, () => ({ team_id: 'team-100', organization_id: organizationId })),
      { team_id: 'team-100', organization_id: 'org-2' },
    ],
  };
  const fetchPage: typeof fetch = async input => {
    const url = new URL(String(input));
    requests.push(url);
    const query = url.searchParams;
    const table = url.pathname.split('/').at(-1) ?? '';
    const offset = Number(query.get('offset') ?? 0);
    const limit = Number(query.get('limit') ?? 100);
    if (table === 'organization_users' && memberError && offset > 0) {
      return Response.json({ code: memberError, message: 'Falló la lectura de miembros' }, { status: 400 });
    }
    const ids = query.get('team_id')?.slice(4, -1).split(',');
    return Response.json((tables[table] ?? [])
      .filter(row => query.get('organization_id') === 'eq.' + row.organization_id)
      .filter(row => !ids || ids.includes(String(row.team_id)))
      .slice(offset, offset + limit));
  };
  const client = createClient<Database>('https://db.example.test', 'token-de-prueba', {
    global: { fetch: fetchPage },
  });
  return { client, requests };
}

describe('árbol de jerarquía empresarial', () => {
  it('conserva equipos y miembros después del primer rango con aislamiento por organización', async () => {
    const { client, requests } = setup();
    const [region] = await listBusinessHierarchy(client, organizationId);
    expect(region).toMatchObject({ teams_count: 101, users_count: 101 });
    expect(region.zones[0].teams.at(-1)).toMatchObject({ id: 'team-100', members_count: 101 });
    expect(requests.every(url => url.searchParams.get('organization_id') === 'eq.' + organizationId)).toBe(true);
    expect(requests.filter(url => url.pathname.endsWith('/organization_users'))
      .every(url => (url.searchParams.get('team_id')?.split(',').length ?? 0) <= 100)).toBe(true);
    expect(requests.filter(url => url.pathname.endsWith('/organization_teams'))
      .every(url => url.searchParams.get('order') === 'name.asc,id.asc')).toBe(true);
  });

  it('propaga un fallo de permisos de una página posterior', async () => {
    const { client } = setup('42501');
    await expect(listBusinessHierarchy(client, organizationId)).rejects.toMatchObject({ code: '42501' });
  });


  it('pagina regiones sin perder el filtro activo y admite incluir inactivas', async () => {
    const { client, requests } = setup();
    vi.mocked(createServerClient).mockResolvedValue(client as Awaited<ReturnType<typeof createServerClient>>);
    vi.mocked(requireBusiness).mockResolvedValue({ organizationId } as never);
    const url = 'https://academy.example.test/api/empresa/business/hierarchy/regions';
    const params = Promise.resolve({ orgSlug: 'empresa' });
    expect((await getRegions(new NextRequest(url), { params })).status).toBe(200);
    const activeRequests = requests.splice(0);
    expect(activeRequests.length).toBeGreaterThan(1);
    expect(activeRequests.every(request => request.searchParams.get('is_active') === 'eq.true')).toBe(true);
    expect((await getRegions(new NextRequest(url + '?includeInactive=true'), { params })).status).toBe(200);
    expect(requests.every(request => request.searchParams.get('is_active') === null)).toBe(true);
    expect(requests.every(request => request.searchParams.get('limit') === '100')).toBe(true);
  });
});
