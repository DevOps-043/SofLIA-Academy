import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requireBusiness } from '@/lib/auth/requireBusiness';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/types';

import { GET } from '../route';

vi.mock('@/lib/auth/requireBusiness', () => ({ requireBusiness: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

const organizationId = 'org-1';
const nodeId = 'parent-1';

function mockDatabase(failAssignments = false) {
  const requests: URL[] = [];
  const courses = Array.from({ length: 101 }, (_, index) => ({
    id: 'assignment-' + index, status: 'assigned', course: { id: 'course-' + index },
  }));
  const children = Array.from({ length: 101 }, (_, index) => ({
    id: 'child-' + index, users_count: [{ count: 1 }], manager: null,
  }));
  const fetchPage: typeof fetch = async input => {
    const url = new URL(String(input));
    requests.push(url);
    const query = url.searchParams;
    if (query.get('id') === 'eq.' + nodeId) {
      return Response.json({ id: nodeId, manager: null });
    }
    const offset = Number(query.get('offset') ?? 0);
    const limit = Number(query.get('limit') ?? 100);
    if (query.get('parent_id') === 'eq.' + nodeId) {
      return Response.json(children.slice(offset, offset + limit));
    }
    if (failAssignments && offset > 0) {
      return Response.json({ code: '42501', message: 'Error leyendo asignaciones' }, { status: 400 });
    }
    return Response.json(courses.slice(offset, offset + limit));
  };
  vi.mocked(createAdminClient).mockReturnValue(createClient<Database>(
    'https://db.example.test', 'token-de-prueba', { global: { fetch: fetchPage } },
  ));
  return requests;
}

function requestNode() {
  return GET(new NextRequest('https://academy.example.test/api/empresa/business/hierarchy/nodes/parent-1'), {
    params: Promise.resolve({ orgSlug: 'empresa', nodeId }),
  });
}

describe('detalle paginado de un nodo', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireBusiness).mockResolvedValue({ organizationId } as never);
  });

  it('devuelve todos los hijos y cursos del nodo autorizado', async () => {
    const requests = mockDatabase();
    const response = await requestNode();
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.children).toHaveLength(101);
    expect(data.children[100]).toMatchObject({ id: 'child-100', users_count: 1 });
    expect(data.courses).toHaveLength(101);
    expect(data.courses[100]).toMatchObject({ assignment_id: 'assignment-100', id: 'course-100' });
    expect(requests.filter(url => url.pathname.endsWith('/organization_nodes'))
      .every(url => url.searchParams.get('organization_id') === 'eq.' + organizationId)).toBe(true);
    expect(requests.filter(url => url.pathname.endsWith('/organization_node_courses'))
      .every(url => url.searchParams.get('node_id') === 'eq.' + nodeId)).toBe(true);
  });

  it('responde 500 cuando una página de cursos no se puede leer', async () => {
    mockDatabase(true);
    const response = await requestNode();
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).not.toHaveProperty('data');
  });
});
