// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { assertLegacyCourseImportCompatible, hybridPublicationRouteSchema } from '../contracts/hybrid-publication-route';
import { createNewCourseFromPayload, updateExistingCourseFromPayload } from '../course-mutations';
import { applyPayloadToCourse } from '../apply-payload';
import { buildCoursePreviewFromPayload } from '../preview';
import type { CourseEnginePayload } from '../types';

const fixture = () => JSON.parse(readFileSync(resolve(process.cwd(), 'src/lib/course-import/contracts/fixtures/hybrid-route-v2.json'), 'utf8'));

describe('contrato portable de recorrido híbrido', () => {
  it('conserva todos los destinos y sus IDs con Zod 3', () => {
    const packet = fixture();
    expect(hybridPublicationRouteSchema.parse(packet)).toEqual(packet);
    packet.delivery.curriculum[0].lessons.reverse();
    expect(hybridPublicationRouteSchema.safeParse(packet).success).toBe(true);
  });

  it('rechaza cobertura incompleta, IDs duplicados y referencias ajenas', () => {
    const missing = fixture(); missing.delivery.sessions[0].coverage.shift();
    const duplicate = fixture(); duplicate.delivery.route.push(duplicate.delivery.route[1]);
    const foreign = fixture(); foreign.delivery.academy_lesson_ids.push('foreign');
    const unknown = fixture(); unknown.delivery.sessions[0].starts_at = '2026-12-01T12:00:00Z';
    for (const packet of [missing, duplicate, foreign, unknown]) {
      expect(hybridPublicationRouteSchema.safeParse(packet).success).toBe(false);
    }
  });

  it('exige repaso explícito si otra sesión vuelve a cubrir la misma lección', () => {
    const packet = fixture();
    const another = structuredClone(packet.delivery.sessions[0]);
    another.session_id = '10000000-0000-4000-8000-000000000006';
    packet.delivery.sessions.push(another);
    packet.delivery.route.push({ kind: 'SYNCHRONOUS', session_id: another.session_id });
    expect(hybridPublicationRouteSchema.safeParse(packet).success).toBe(false);
    another.coverage.forEach((entry: { review: boolean }) => { entry.review = true; });
    expect(hybridPublicationRouteSchema.safeParse(packet).success).toBe(true);
  });

  it('no permite que el importador v1 descarte metadatos híbridos ni versiones desconocidas', () => {
    expect(() => assertLegacyCourseImportCompatible({ course: {}, modules: [] })).not.toThrow();
    expect(() => assertLegacyCourseImportCompatible({ source: { version: '1.0' }, course: {} })).not.toThrow();
    expect(() => assertLegacyCourseImportCompatible(fixture())).toThrow('COURSE_IMPORT_V2_REQUIRES_ATOMIC_APPROVAL');
    expect(() => assertLegacyCourseImportCompatible({ source: { version: '2.0' }, delivery: {} })).toThrow('COURSE_IMPORT_INVALID_HYBRID_ROUTE');
    expect(() => assertLegacyCourseImportCompatible({ source: { version: '3.0' } })).toThrow('COURSE_IMPORT_UNSUPPORTED_VERSION');
    for (const key of ['delivery', 'hybridRoute', 'hybrid_route', 'sessions', 'mode', 'modality', 'delivery_mode']) {
      expect(() => assertLegacyCourseImportCompatible({ [key]: {} })).toThrow('COURSE_IMPORT_LEGACY_DELIVERY_NOT_SUPPORTED');
    }
  });

  it('rechaza v2 antes de insertar, actualizar o limpiar contenido del curso', async () => {
    const from = vi.fn(() => { throw new Error('No debe tocar contenido'); });
    const database = { from } as unknown as Parameters<typeof applyPayloadToCourse>[0];
    const packet = fixture() as CourseEnginePayload;
    await expect(createNewCourseFromPayload(database, packet, 'instructor', 'admin')).rejects.toThrow('V2_REQUIRES_ATOMIC_APPROVAL');
    await expect(updateExistingCourseFromPayload(database, 'course', packet, 'instructor', 'admin')).rejects.toThrow('V2_REQUIRES_ATOMIC_APPROVAL');
    await expect(applyPayloadToCourse(database, 'course', 'instructor', packet)).rejects.toThrow('V2_REQUIRES_ATOMIC_APPROVAL');
    expect(from).not.toHaveBeenCalled();
    expect(() => buildCoursePreviewFromPayload({ id: 'staging', payload: packet })).toThrow('V2_REQUIRES_ATOMIC_APPROVAL');
  });

  it('una aprobación legacy con un vínculo antiguo no aplica contenido al curso v2', async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const is = vi.fn().mockReturnValue({ select: () => ({ maybeSingle }) });
    const from = vi.fn().mockReturnValue({ update: () => ({ eq: () => ({ is }) }) });
    const database = { from } as unknown as Parameters<typeof updateExistingCourseFromPayload>[0];
    const legacy = { source: { version: '1.0' }, course: { title: 'Curso anterior' }, modules: [] };
    await expect(updateExistingCourseFromPayload(database, 'course', legacy, 'instructor', 'admin'))
      .rejects.toThrow('COURSE_IMPORT_TARGET_UNAVAILABLE');
    expect(is).toHaveBeenCalledWith('hybrid_organization_id', null);
    expect(from.mock.calls).toEqual([['courses']]);
  });
});
