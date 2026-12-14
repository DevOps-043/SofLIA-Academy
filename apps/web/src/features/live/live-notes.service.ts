import 'server-only';
import {
  createNotebookNote,
  deleteNotebookNote,
  NotebookError,
} from '@/features/notebook/services/notebook.server.service';
import { enqueueNoteEnrichment } from '@/features/notebook/services/notebook-enrichment.server.service';
import { stripHtmlToText } from '@/features/notebook/services/notebook-enrichment.normalizer';
import { NOTEBOOK_MAX_CONTENT_LENGTH } from '@/features/notebook/types';
import { checked, LiveError, type LiveContext } from './server';
import { readLiveCourseOutline, type LiveCourseOutline } from './live-course-outline.server';
import {
  liveNotesResponseSchema,
  type LiveNote,
  type LiveNotesOperation,
  type LiveNotesResponse,
} from './live-notes.contract';
import type { LiveSession } from './types';

const notesLimit = 100;
const lessonsLimit = 500;
const excerptLength = 400;
export const LIVE_NOTE_TAG = 'Clase en vivo';
export const LIVE_NOTE_TUTOR_TAG = 'SofLIA';

type CreateOperation = Extract<LiveNotesOperation, { type: 'create' }>;
type NoteRow = { note_id: string; note_title: string; note_content: string; lesson_id: string | null; created_at: string | null; updated_at: string | null };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Párrafos separados por líneas en blanco; todo el texto se escapa como texto plano. */
function toParagraphs(value: string): string {
  return value
    .trim()
    .split(/\n\s*\n/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean)
    .map(paragraph => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** HTML del apunte: la respuesta de SofLIA se guarda como texto escapado, nunca como HTML del cliente. */
export function buildLiveNoteHtml(sessionTitle: string, operation: Pick<CreateOperation, 'kind' | 'question' | 'text'>): string {
  if (operation.kind === 'free_text') return toParagraphs(operation.text);
  return [
    '<section data-note-section="soflia-live-session">',
    `<h2>SofLIA · ${escapeHtml(sessionTitle)}</h2>`,
    ...(operation.question ? ['<h3>Tu pregunta</h3>', toParagraphs(operation.question)] : []),
    '<h3>Respuesta de SofLIA</h3>',
    toParagraphs(operation.text),
    '</section>',
  ].join('');
}

function excerpt(html: string): string {
  return stripHtmlToText(html).slice(0, excerptLength);
}

/** Conserva los códigos del libro de apuntes (403, 404, 422) con su mensaje. */
async function notebookCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof NotebookError) throw new LiveError(error.status, error.message);
    throw error;
  }
}

async function sessionCourse(context: LiveContext, session: LiveSession): Promise<LiveCourseOutline> {
  const course = await readLiveCourseOutline(context.db, session.course_id);
  if (!course) throw new LiveError(404, 'El curso de la sesión no está disponible.');
  return course;
}

async function listNotes(context: LiveContext, course: LiveCourseOutline, lessonId?: string): Promise<LiveNote[]> {
  const lessonIds = course.lessons.map(lesson => lesson.id);
  if (lessonId && !lessonIds.includes(lessonId)) throw new LiveError(422, 'La lección no pertenece al curso de la sesión.');
  if (!lessonIds.length) return [];
  const query = context.db.from('user_lesson_notes')
    .select('note_id,note_title,note_content,lesson_id,created_at,updated_at')
    .eq('user_id', context.userId)
    .eq('organization_id', context.orgId);
  const scoped = lessonId ? query.eq('lesson_id', lessonId) : query.in('lesson_id', lessonIds);
  const rows = checked(await scoped
    .order('created_at', { ascending: false })
    .order('note_id', { ascending: false })
    .limit(notesLimit)) as NoteRow[] | null;
  return (rows ?? []).flatMap(row => row.lesson_id ? [{
    id: row.note_id,
    lesson_id: row.lesson_id,
    title: row.note_title.slice(0, 256),
    excerpt: excerpt(row.note_content),
    created_at: row.created_at ?? '',
    updated_at: row.updated_at ?? row.created_at ?? '',
  }] : []);
}

async function createNote(context: LiveContext, session: LiveSession, operation: CreateOperation): Promise<LiveNote> {
  const content = buildLiveNoteHtml(session.title, operation);
  if (content.length > NOTEBOOK_MAX_CONTENT_LENGTH) throw new LiveError(422, 'El apunte supera el tamaño permitido.');
  // El curso siempre es el de la sesión; el libro de apuntes valida lección, inscripción y saneamiento.
  const note = await notebookCall(() => createNotebookNote({
    userId: context.userId,
    organizationId: context.orgId,
    input: {
      courseId: session.course_id,
      lessonId: operation.lesson_id,
      title: operation.title,
      content,
      tags: operation.kind === 'tutor_answer' ? [LIVE_NOTE_TAG, LIVE_NOTE_TUTOR_TAG] : [LIVE_NOTE_TAG],
      source: 'import',
    },
  }));
  await enqueueNoteEnrichment({
    contentHtml: note.content,
    noteId: note.noteId,
    organizationId: context.orgId,
    sourceType: note.source,
    title: note.title,
    userId: context.userId,
  });
  return {
    id: note.noteId,
    lesson_id: note.lessonId,
    title: note.title.slice(0, 256),
    excerpt: excerpt(note.content),
    created_at: note.createdAt,
    updated_at: note.updatedAt,
  };
}

async function deleteNote(context: LiveContext, course: LiveCourseOutline, noteId: string) {
  // Desde la clase solo se eliminan apuntes propios del curso de la sesión.
  const note = checked(await context.db.from('user_lesson_notes').select('note_id,lesson_id')
    .eq('note_id', noteId).eq('user_id', context.userId).eq('organization_id', context.orgId).maybeSingle());
  if (!note?.lesson_id || !course.lessons.some(lesson => lesson.id === note.lesson_id)) throw new LiveError(404, 'Nota no encontrada.');
  await notebookCall(() => deleteNotebookNote({ userId: context.userId, organizationId: context.orgId, noteId }));
}

/** Libro de apuntes desde Hub: el acceso a la sesión ya fue verificado por la ruta. */
export async function executeLiveNotes(context: LiveContext, session: LiveSession, operation: LiveNotesOperation): Promise<LiveNotesResponse> {
  switch (operation.type) {
    case 'context': {
      const course = await sessionCourse(context, session);
      return liveNotesResponseSchema.parse({
        course: { id: course.id, title: course.title.slice(0, 300) },
        lessons: course.lessons.filter(lesson => lesson.published).slice(0, lessonsLimit)
          .map(lesson => ({ id: lesson.id, title: lesson.title.slice(0, 300) })),
      });
    }
    case 'list':
      return liveNotesResponseSchema.parse({ notes: await listNotes(context, await sessionCourse(context, session), operation.lesson_id) });
    case 'create':
      return liveNotesResponseSchema.parse({ note: await createNote(context, session, operation) });
    case 'delete':
      await deleteNote(context, await sessionCourse(context, session), operation.note_id);
      return liveNotesResponseSchema.parse({ deleted: true });
  }
}
