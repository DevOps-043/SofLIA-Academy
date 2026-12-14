// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotebookNote, deleteNotebookNote, NotebookError } from '@/features/notebook/services/notebook.server.service';
import { enqueueNoteEnrichment } from '@/features/notebook/services/notebook-enrichment.server.service';
import { buildLiveNoteHtml, executeLiveNotes } from '../live-notes.service';
import { liveNotesRequestSchema } from '../live-notes.contract';
import type { LiveContext } from '../server';
import type { LiveSession } from '../types';

vi.mock('@/features/notebook/services/notebook.server.service', () => {
  class NotebookError extends Error {
    constructor(message: string, public readonly status: 403 | 404 | 422 = 422) { super(message); }
  }
  return { createNotebookNote: vi.fn(), deleteNotebookNote: vi.fn(), NotebookError };
});
vi.mock('@/features/notebook/services/notebook-enrichment.server.service', () => ({ enqueueNoteEnrichment: vi.fn() }));

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const user = id(1), org = id(2), course = id(3);
const session = { id: id(4), course_id: course, title: 'Clase & práctica', status: 'live' } as LiveSession;
const lesson = (n: number, published = true) => ({ lesson_id: id(100 + n), lesson_title: `Lección ${n}`, lesson_order_index: n, is_published: published });

type Call = { table: string; method: string; args: unknown[] };
function database(tables: Record<string, unknown>) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const result = () => ({ data: tables[table] ?? null, error: null });
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'in', 'order', 'limit']) {
      query[method] = (...args: unknown[]) => { calls.push({ table, method, args }); return query; };
    }
    query.maybeSingle = async () => result();
    query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
    return query;
  };
  const context = { userId: user, orgId: org, db: { from } } as unknown as LiveContext;
  return { context, calls };
}

const courseTables = {
  courses: { id: course, title: 'IA aplicada', description: 'Descripción' },
  course_modules: [
    { module_order_index: 2, course_lessons: [lesson(3)] },
    { module_order_index: 1, course_lessons: [lesson(2), lesson(1), lesson(9, false)] },
  ],
};

const detail = {
  noteId: id(50), lessonId: id(101), title: 'Respuesta de SofLIA', content: '<h2>SofLIA</h2><p>Texto</p>',
  source: 'import', createdAt: '2026-12-13T18:00:00.000Z', updatedAt: '2026-12-13T18:00:00.000Z',
};

beforeEach(() => vi.resetAllMocks());

describe('contrato de apuntes desde Hub', () => {
  it('no acepta curso, usuario ni campos adicionales del cliente', () => {
    const base = { organization_slug: 'acme', session_id: session.id };
    expect(liveNotesRequestSchema.safeParse({ ...base, operation: { type: 'context' } }).success).toBe(true);
    expect(liveNotesRequestSchema.safeParse({ ...base, course_id: course, operation: { type: 'context' } }).success).toBe(false);
    expect(liveNotesRequestSchema.safeParse({ ...base, operation: { type: 'list', course_id: course } }).success).toBe(false);
    expect(liveNotesRequestSchema.safeParse({ ...base, operation: { type: 'create', lesson_id: id(101), title: 'T', kind: 'free_text', text: 'x'.repeat(8001) } }).success).toBe(false);
  });
});

describe('apuntes de la clase en vivo', () => {
  it('entrega el curso de la sesión y sus lecciones publicadas en orden', async () => {
    const { context, calls } = database(courseTables);
    await expect(executeLiveNotes(context, session, { type: 'context' })).resolves.toEqual({
      course: { id: course, title: 'IA aplicada' },
      lessons: [{ id: id(101), title: 'Lección 1' }, { id: id(102), title: 'Lección 2' }, { id: id(103), title: 'Lección 3' }],
    });
    expect(calls).toContainEqual({ table: 'courses', method: 'eq', args: ['id', course] });
  });

  it('lista apuntes propios del curso con extracto en texto plano', async () => {
    const rows = [
      { note_id: id(60), note_title: 'Nota', note_content: `<p>Hola <strong>mundo</strong> &amp; más</p>${'<p>x</p>'.repeat(500)}`, lesson_id: id(102), created_at: '2026-12-13T18:00:00Z', updated_at: null },
      { note_id: id(61), note_title: 'Compendio', note_content: '<p>Sin lección</p>', lesson_id: null, created_at: null, updated_at: null },
    ];
    const { context, calls } = database({ ...courseTables, user_lesson_notes: rows });
    const result = await executeLiveNotes(context, session, { type: 'list' });
    expect(result.notes).toHaveLength(1);
    expect(result.notes![0]).toMatchObject({ id: id(60), lesson_id: id(102), title: 'Nota', updated_at: '2026-12-13T18:00:00Z' });
    expect(result.notes![0].excerpt.startsWith('Hola mundo & más')).toBe(true);
    expect(result.notes![0].excerpt).toHaveLength(400);
    const noteCalls = calls.filter(call => call.table === 'user_lesson_notes');
    expect(noteCalls).toEqual(expect.arrayContaining([
      { table: 'user_lesson_notes', method: 'eq', args: ['user_id', user] },
      { table: 'user_lesson_notes', method: 'eq', args: ['organization_id', org] },
      { table: 'user_lesson_notes', method: 'in', args: ['lesson_id', [id(101), id(102), id(109), id(103)]] },
      { table: 'user_lesson_notes', method: 'order', args: ['created_at', { ascending: false }] },
      { table: 'user_lesson_notes', method: 'limit', args: [100] },
    ]));
  });

  it('rechaza filtrar por una lección ajena al curso de la sesión', async () => {
    const { context, calls } = database(courseTables);
    await expect(executeLiveNotes(context, session, { type: 'list', lesson_id: id(999) })).rejects.toMatchObject({ status: 422 });
    expect(calls.some(call => call.table === 'user_lesson_notes')).toBe(false);
  });

  it('guarda la respuesta de SofLIA escapada en el curso de la sesión y encola el enriquecimiento', async () => {
    vi.mocked(createNotebookNote).mockResolvedValue(detail as never);
    const { context } = database(courseTables);
    const result = await executeLiveNotes(context, session, {
      type: 'create', lesson_id: id(101), title: 'Respuesta de SofLIA', kind: 'tutor_answer',
      question: '¿Qué es <script>?', text: 'Primer párrafo\ncon salto\n\nVer [Guía](https://soflia.ai/guia)',
    });
    const input = vi.mocked(createNotebookNote).mock.calls[0][0];
    expect(input).toMatchObject({ userId: user, organizationId: org, input: {
      courseId: course, lessonId: id(101), title: 'Respuesta de SofLIA', source: 'import', tags: ['Clase en vivo', 'SofLIA'],
    } });
    expect(input.input.content).toBe('<section data-note-section="soflia-live-session"><h2>SofLIA · Clase &amp; práctica</h2>'
      + '<h3>Tu pregunta</h3><p>¿Qué es &lt;script&gt;?</p><h3>Respuesta de SofLIA</h3>'
      + '<p>Primer párrafo<br>con salto</p><p>Ver [Guía](https://soflia.ai/guia)</p></section>');
    expect(enqueueNoteEnrichment).toHaveBeenCalledWith(expect.objectContaining({ noteId: id(50), organizationId: org, userId: user }));
    expect(result).toEqual({ note: {
      id: id(50), lesson_id: id(101), title: 'Respuesta de SofLIA', excerpt: 'SofLIA Texto',
      created_at: detail.createdAt, updated_at: detail.updatedAt,
    } });
  });

  it('guarda texto libre solo como párrafos y conserva los códigos del libro de apuntes', async () => {
    expect(buildLiveNoteHtml('Clase', { kind: 'free_text', text: 'Uno\n\n\nDos <b>' })).toBe('<p>Uno</p><p>Dos &lt;b&gt;</p>');
    expect(buildLiveNoteHtml('Clase', { kind: 'tutor_answer', text: 'Solo respuesta' })).not.toContain('Tu pregunta');
    vi.mocked(createNotebookNote).mockRejectedValue(new NotebookError('No tienes acceso a este curso en tu organización.', 403));
    const { context } = database(courseTables);
    await expect(executeLiveNotes(context, session, { type: 'create', lesson_id: id(101), title: 'Idea', kind: 'free_text', text: 'Idea' }))
      .rejects.toMatchObject({ status: 403, message: 'No tienes acceso a este curso en tu organización.' });
    expect(vi.mocked(createNotebookNote).mock.calls[0][0].input.tags).toEqual(['Clase en vivo']);
    expect(enqueueNoteEnrichment).not.toHaveBeenCalled();
  });

  it('elimina solo apuntes propios del curso de la sesión', async () => {
    const owned = database({ ...courseTables, user_lesson_notes: { note_id: id(60), lesson_id: id(103) } });
    await expect(executeLiveNotes(owned.context, session, { type: 'delete', note_id: id(60) })).resolves.toEqual({ deleted: true });
    expect(deleteNotebookNote).toHaveBeenCalledWith({ userId: user, organizationId: org, noteId: id(60) });

    vi.mocked(deleteNotebookNote).mockClear();
    const foreign = database({ ...courseTables, user_lesson_notes: { note_id: id(61), lesson_id: id(777) } });
    await expect(executeLiveNotes(foreign.context, session, { type: 'delete', note_id: id(61) })).rejects.toMatchObject({ status: 404 });
    const missing = database({ ...courseTables, user_lesson_notes: null });
    await expect(executeLiveNotes(missing.context, session, { type: 'delete', note_id: id(62) })).rejects.toMatchObject({ status: 404 });
    expect(deleteNotebookNote).not.toHaveBeenCalled();

    vi.mocked(deleteNotebookNote).mockRejectedValue(new NotebookError('Los apuntes generados por SofLIA son de solo lectura.', 422));
    await expect(executeLiveNotes(owned.context, session, { type: 'delete', note_id: id(60) })).rejects.toMatchObject({ status: 422 });
  });

  it('informa cuando el curso de la sesión ya no existe', async () => {
    const { context } = database({});
    await expect(executeLiveNotes(context, session, { type: 'context' })).rejects.toMatchObject({ status: 404 });
  });
});
