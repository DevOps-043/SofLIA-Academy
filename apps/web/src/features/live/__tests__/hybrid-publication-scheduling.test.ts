// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '@/lib/course-import/contracts/fixtures/hybrid-package-v2.json';
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import { scheduleHybridTemplate } from '../hybrid-publications.server';
import { scheduleSession } from '../services/schedule.service';
import type { LiveContext } from '../server';

vi.mock('@/lib/course-import/admin-client', () => ({ createAdminSupabase: vi.fn() }));
vi.mock('../services/schedule.service', () => ({ scheduleSession: vi.fn() }));
vi.mock('../hybrid-publication-config', () => ({ hybridWorkspaceEnabled: () => true }));

const reserve = vi.fn();
const context = {
  db: { rpc: reserve },
  orgId: fixture.source.organization_id, userId: fixture.course.instructor_id, canTeach: true, isAdmin: false,
} as LiveContext;
const request = {
  publicationId: fixture.source.publication_id,
  templateId: fixture.session_preparations[0].session_id,
  requestId: '10000000-0000-4000-8000-000000000030',
  startsAt: '2099-01-15T16:30:00Z',
};
const courseId = '10000000-0000-4000-8000-000000000031';

function mockPublication(originalTitle: string, instructorId = context.userId) {
  const publication = structuredClone(fixture);
  publication.delivery.sessions[0].title = originalTitle;
  const rows: Record<string, unknown> = {
    hybrid_publication_revisions: { ...fixture.source, source_organization_id: context.orgId, payload: publication },
    hybrid_publication_artifacts: { course_id: courseId },
    hybrid_publication_decisions: { revision: fixture.source.revision, status: 'APPROVED' },
    hybrid_publication_live_sessions: [],
    courses: { id: courseId, instructor_id: instructorId, is_active: true, hybrid_activated_at: '2026-11-28T00:00:00Z' },
  };
  const db = {
    from(table: string) {
      const response = { data: rows[table], error: null };
      const query = {
        select: () => query, eq: () => query, order: () => query, limit: () => query,
        single: async () => response, maybeSingle: async () => response,
        then: (resolve: (value: typeof response) => void) => resolve(response),
      };
      return query;
    },
  };
  vi.mocked(createAdminSupabase).mockReturnValue(db as unknown as ReturnType<typeof createAdminSupabase>);
  return publication;
}

beforeEach(() => {
  vi.clearAllMocks();
  reserve.mockResolvedValue({ data: { kind: 'reserved', requestId: request.requestId }, error: null });
});

describe('título de aula de una publicación híbrida', () => {
  it('programa una plantilla histórica con el título elegido y conserva su preparación aprobada', async () => {
    const original = 'A'.repeat(161);
    const publication = mockPublication(original);
    const title = 'Gestión del tiempo';

    await scheduleHybridTemplate(context, { ...request, title: ` ${title} ` });

    expect(scheduleSession).toHaveBeenCalledWith(context, expect.objectContaining({
      title, request_id: request.requestId, duration_minutes: publication.delivery.sessions[0].minutes,
    }), expect.objectContaining({
      publicationId: request.publicationId, templateId: request.templateId,
      state: expect.objectContaining({
        engine_preparation: publication.session_preparations[0].template.preparation,
      }),
    }));
    expect(publication.delivery.sessions[0].title).toBe(original);
    expect(reserve).toHaveBeenCalledWith('reserve_hybrid_template_schedule', expect.objectContaining({
      p_org: context.orgId, p_actor: context.userId, p_template: request.templateId, p_request: request.requestId,
    }));
    expect(reserve.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(scheduleSession).mock.invocationCallOrder[0]);
  });

  it('exige un título válido antes de reservar el aula y conserva la autorización del instructor', async () => {
    mockPublication('A'.repeat(161));
    for (const title of [undefined, '  ', 'B'.repeat(161)]) {
      await expect(scheduleHybridTemplate(context, { ...request, title })).rejects.toMatchObject({ status: 409 });
    }
    mockPublication('A'.repeat(161), '10000000-0000-4000-8000-000000000032');
    await expect(scheduleHybridTemplate(context, { ...request, title: 'Gestión del tiempo' })).rejects.toMatchObject({ status: 404 });
    expect(scheduleSession).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });

  it('programa una plantilla válida con su título original sin exigir un campo nuevo', async () => {
    const title = 'A'.repeat(160);
    mockPublication(title);
    await scheduleHybridTemplate(context, request);
    expect(scheduleSession).toHaveBeenCalledWith(context, expect.objectContaining({ title }), expect.any(Object));
  });
});

it('conserva el título aprobado aunque el cliente envíe una etiqueta de QA diferente',async()=>{
 const title='Diseño de una actividad de aula con IA';const publication=mockPublication(title);
 await scheduleHybridTemplate(context,{...request,title:'QA interno · IA en la educación'});
 expect(scheduleSession).toHaveBeenCalledWith(context,expect.objectContaining({title,request_id:request.requestId}),expect.objectContaining({state:expect.objectContaining({engine_preparation:publication.session_preparations[0].template.preparation})}));
 expect(publication.delivery.sessions[0].title).toBe(title);
});
