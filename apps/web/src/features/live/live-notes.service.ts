import 'server-only';
import {
  createNotebookNote,
  deleteNotebookNote,
  fetchNotebookNote,
  NotebookError,
  sanitizeNotebookContent,
  updateNotebookNote,
} from '@/features/notebook/services/notebook.server.service';
import { listNotebookNotes } from '@/features/notebook/services/notebook-list.server.service';
import {
  enqueueNoteEnrichment,
  fetchNoteEnrichmentState,
} from '@/features/notebook/services/notebook-enrichment.server.service';
import {
  askNotebookAssistant,
  NOTEBOOK_ASSISTANT_BLOCKED_MESSAGE,
  NOTEBOOK_ASSISTANT_UNAVAILABLE_MESSAGE,
} from '@/features/notebook/services/notebook-assistant.server.service';
import { stripHtmlToText } from '@/features/notebook/services/notebook-enrichment.normalizer';
import { NOTEBOOK_MAX_CONTENT_LENGTH, NOTEBOOK_MAX_TAGS, type NotebookNoteDetail } from '@/features/notebook/types';
import { logger } from '@/lib/utils/logger';
import { checked, LiveError, type LiveContext } from './server';
import { readLiveCourseOutline, type LiveCourseOutline } from './live-course-outline.server';
import {
  liveNotesResponseSchema,
  type LiveNote,
  type LiveNoteDetail,
  type LiveNotesOperation,
  type LiveNotesResponse,
  type LIVE_NOTE_ASSIST_ACTIONS,
} from './live-notes.contract';
import type { LiveSession } from './types';

const notesLimit = 100;
const lessonsLimit = 500;
const excerptLength = 400;
const tagLength = 64;
const contentHtmlLimit = 80000;
const assistantTextLimit = 8000;
export const LIVE_NOTE_TAG = 'Clase en vivo';
export const LIVE_NOTE_TUTOR_TAG = 'SofLIA';

type Operation<T extends LiveNotesOperation['type']> = Extract<LiveNotesOperation, { type: T }>;
type LiveNoteEnrichment = NonNullable<LiveNoteDetail['enrichment']>;
type AssistAction = (typeof LIVE_NOTE_ASSIST_ACTIONS)[number];
type NoteFields = { noteId: string; lessonId: string | null; title: string; tags: string[]; source: string; createdAt: string; updatedAt: string };

/** Datos de la petición que no forman parte de la operación (nunca deciden el acceso). */
export type LiveNotesRequestOptions = { organizationSlug?: string; origin?: string };

/**
 * Peticiones al asistente SofLIA del libro de apuntes. Las acciones de lectura
 * piden explícitamente no proponer cambios; `improve` sí espera la reescritura.
 */
export const LIVE_NOTE_ASSIST_MESSAGES: Record<AssistAction, string> = {
  summarize: 'Haz un resumen breve de este apunte con sus ideas clave, en viñetas. Es una consulta: no modifiques el apunte.',
  explain: 'Explícame el contenido de este apunte de forma sencilla, como si fuera la primera vez que veo el tema, con un ejemplo si ayuda. Es una consulta: no modifiques el apunte.',
  study_questions: 'Escribe de 3 a 5 preguntas de estudio basadas solo en este apunte, cada una con su respuesta breve. Es una consulta: no modifiques el apunte.',
  improve: 'Mejora la redacción de este apunte: corrige ortografía, gramática y claridad sin cambiar su significado ni añadir información nueva.',
};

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
export function buildLiveNoteHtml(sessionTitle: string, operation: { kind: Operation<'create'>['kind']; question?: string; text: string }): string {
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

/** Etiquetas sin vacías ni duplicadas (sin distinguir mayúsculas), con el límite del libro de apuntes. */
export function mergeLiveNoteTags(required: string[], extra: string[] = []): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of [...required, ...extra]) {
    const tag = raw.trim().slice(0, tagLength);
    const key = tag.toLocaleLowerCase('es');
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags.slice(0, NOTEBOOK_MAX_TAGS);
}

/** Texto legible de una reescritura HTML: conserva párrafos y viñetas. */
function readableText(html: string): string {
  return html
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|li|ul|ol|section|div)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`;
}

/** Mismo saneamiento enriquecido del libro de apuntes también a la salida. */
function safeContentHtml(content: string): string {
  const html = sanitizeNotebookContent(content);
  if (html.length <= contentHtmlLimit) return html;
  return `<p>${escapeHtml(stripHtmlToText(html).slice(0, 12000))}</p>`;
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

function notebookScope(context: LiveContext) {
  return { userId: context.userId, organizationId: context.orgId };
}

/** URL absoluta del libro de apuntes de la organización; se omite si no hay base válida. */
function notebookUrl(options: LiveNotesRequestOptions): string | undefined {
  if (!options.organizationSlug) return undefined;
  for (const base of [process.env.NEXT_PUBLIC_APP_URL, options.origin]) {
    if (!base) continue;
    try {
      const url = new URL(`/${encodeURIComponent(options.organizationSlug)}/business-user/notebook`, base);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString();
    } catch {
      // Base mal configurada: se prueba la siguiente.
    }
  }
  return undefined;
}

async function sessionCourse(context: LiveContext, session: LiveSession): Promise<LiveCourseOutline> {
  const course = await readLiveCourseOutline(context.db, session.course_id);
  if (!course) throw new LiveError(404, 'El curso de la sesión no está disponible.');
  return course;
}

function hasLesson(course: LiveCourseOutline, lessonId: string | null | undefined): lessonId is string {
  return !!lessonId && course.lessons.some(lesson => lesson.id === lessonId);
}

/** Desde la clase solo se alcanzan apuntes propios de una lección del curso de la sesión. */
async function assertSessionCourseNote(context: LiveContext, course: LiveCourseOutline, noteId: string): Promise<void> {
  const note = checked(await context.db.from('user_lesson_notes').select('note_id,lesson_id')
    .eq('note_id', noteId).eq('user_id', context.userId).eq('organization_id', context.orgId).maybeSingle());
  if (!hasLesson(course, note?.lesson_id)) throw new LiveError(404, 'Nota no encontrada.');
}

function toLiveNote(note: NoteFields, plainText: string): LiveNote {
  return {
    id: note.noteId,
    lesson_id: note.lessonId ?? '',
    title: note.title.slice(0, 256),
    excerpt: plainText.slice(0, excerptLength),
    tags: note.tags.map(tag => tag.slice(0, tagLength)).slice(0, NOTEBOOK_MAX_TAGS),
    source: note.source.slice(0, 40),
    created_at: (note.createdAt ?? '').slice(0, 64),
    updated_at: (note.updatedAt || note.createdAt || '').slice(0, 64),
  };
}

/**
 * Estado del enriquecimiento del libro de apuntes: en cola o procesando → pending,
 * agotó reintentos → failed, metadatos guardados → ready, sin datos → unavailable.
 * Si no se puede leer, el apunte se entrega igual con `enrichment: null`.
 */
async function readEnrichment(context: LiveContext, noteId: string): Promise<LiveNoteEnrichment | null> {
  try {
    const state = await fetchNoteEnrichmentState({ ...notebookScope(context), noteId });
    const data = state.enrichment;
    const status: LiveNoteEnrichment['status'] = state.jobStatus === 'pending' || state.jobStatus === 'processing'
      ? 'pending'
      : state.jobStatus === 'failed' ? 'failed' : data ? 'ready' : 'unavailable';
    return {
      status,
      summary: data?.summary ? data.summary.slice(0, 4000) : null,
      key_concepts: (data?.keyConcepts ?? []).map(concept => concept.slice(0, 200)).slice(0, 30),
      suggested_tags: (data?.suggestedTags ?? []).map(tag => tag.slice(0, tagLength)).slice(0, 20),
      knowledge_type: data?.knowledgeType ? data.knowledgeType.slice(0, 64) : null,
    };
  } catch (error) {
    logger.warn('No se pudo leer el enriquecimiento del apunte de la clase', {
      error: error instanceof Error ? error.message : 'unknown',
      noteId,
    });
    return null;
  }
}

async function toLiveNoteDetail(context: LiveContext, note: NotebookNoteDetail): Promise<LiveNoteDetail> {
  const html = safeContentHtml(note.content);
  return {
    ...toLiveNote(note, stripHtmlToText(html)),
    content_html: html,
    enrichment: await readEnrichment(context, note.noteId),
  };
}

async function listNotes(context: LiveContext, course: LiveCourseOutline, operation: Operation<'list'>): Promise<LiveNote[]> {
  if (operation.lesson_id && !hasLesson(course, operation.lesson_id)) throw new LiveError(422, 'La lección no pertenece al curso de la sesión.');
  if (!course.lessons.length) return [];
  const { notes } = await listNotebookNotes({
    ...notebookScope(context),
    filters: {
      courseId: course.id,
      lessonId: operation.lesson_id,
      limit: notesLimit,
      query: operation.query || undefined,
      tag: operation.tag || undefined,
    },
    previewLength: excerptLength,
  });
  // El compendio del curso no tiene lección: no pertenece a la clase.
  return notes.filter(note => hasLesson(course, note.lessonId)).map(note => toLiveNote(note, note.contentPreview));
}

async function getNote(context: LiveContext, course: LiveCourseOutline, noteId: string): Promise<NotebookNoteDetail> {
  await assertSessionCourseNote(context, course, noteId);
  return notebookCall(() => fetchNotebookNote({ ...notebookScope(context), noteId }));
}

async function enqueueEnrichment(context: LiveContext, note: NotebookNoteDetail): Promise<void> {
  await enqueueNoteEnrichment({
    contentHtml: note.content,
    noteId: note.noteId,
    organizationId: context.orgId,
    sourceType: note.source,
    title: note.title,
    userId: context.userId,
  });
}

async function createNote(context: LiveContext, session: LiveSession, operation: Operation<'create'>): Promise<NotebookNoteDetail> {
  // `content_html` (editor enriquecido de Hub) tiene prioridad; `text` conserva el formato escapado.
  const html = operation.content_html?.trim() ? operation.content_html : undefined;
  if (!html && !operation.text) throw new LiveError(400, 'Escribe el contenido del apunte.');
  const content = html ?? buildLiveNoteHtml(session.title, { kind: operation.kind, question: operation.question, text: operation.text ?? '' });
  if (!html && content.length > NOTEBOOK_MAX_CONTENT_LENGTH) throw new LiveError(422, 'El apunte supera el tamaño permitido.');
  const required = operation.kind === 'tutor_answer' ? [LIVE_NOTE_TAG, LIVE_NOTE_TUTOR_TAG] : [LIVE_NOTE_TAG];
  // El curso siempre es el de la sesión. El libro de apuntes valida la lección y sanea el HTML;
  // la asistencia ya verificada por la ruta permite guardar sin inscripción al curso.
  const note = await notebookCall(() => createNotebookNote({
    ...notebookScope(context),
    input: {
      courseId: session.course_id,
      lessonId: operation.lesson_id,
      title: operation.title,
      content,
      tags: mergeLiveNoteTags(required, operation.tags),
      source: 'import',
    },
    verifiedCourseAccess: { reason: 'live_session_attendee', courseId: session.course_id },
  }));
  await enqueueEnrichment(context, note);
  return note;
}

async function updateNote(context: LiveContext, course: LiveCourseOutline, operation: Operation<'update'>): Promise<NotebookNoteDetail> {
  if (operation.title === undefined && operation.content_html === undefined && operation.tags === undefined) {
    throw new LiveError(400, 'Indica el título, el contenido o las etiquetas que quieres cambiar.');
  }
  await assertSessionCourseNote(context, course, operation.note_id);
  const note = await notebookCall(() => updateNotebookNote({
    ...notebookScope(context),
    noteId: operation.note_id,
    input: {
      title: operation.title,
      content: operation.content_html,
      tags: operation.tags === undefined ? undefined : mergeLiveNoteTags([], operation.tags),
    },
  }));
  // Igual que el libro de apuntes: el contenido nuevo vuelve a la cola de enriquecimiento.
  await enqueueEnrichment(context, note);
  return note;
}

async function assistNote(context: LiveContext, course: LiveCourseOutline, operation: Operation<'assist'>): Promise<string> {
  const note = await getNote(context, course, operation.note_id);
  const message = operation.prompt
    ? `${LIVE_NOTE_ASSIST_MESSAGES[operation.action]}\n\nIndicación adicional del usuario: ${operation.prompt}`
    : LIVE_NOTE_ASSIST_MESSAGES[operation.action];
  const result = await askNotebookAssistant({
    message,
    note: { content: note.content, noteId: note.noteId, title: note.title },
  });
  if (result.kind === 'blocked') throw new LiveError(422, NOTEBOOK_ASSISTANT_BLOCKED_MESSAGE);
  if (result.kind === 'unavailable') throw new LiveError(503, NOTEBOOK_ASSISTANT_UNAVAILABLE_MESSAGE);
  // Solo `improve` devuelve la reescritura; Hub la recibe como texto y el usuario decide si la aplica.
  const text = operation.action === 'improve' && result.proposedContent
    ? `${result.reply}\n\n${readableText(result.proposedContent)}`
    : result.reply;
  return clip(text.trim() || 'Listo.', assistantTextLimit);
}

/** Libro de apuntes desde Hub: el acceso a la sesión ya fue verificado por la ruta. */
export async function executeLiveNotes(
  context: LiveContext,
  session: LiveSession,
  operation: LiveNotesOperation,
  options: LiveNotesRequestOptions = {},
): Promise<LiveNotesResponse> {
  switch (operation.type) {
    case 'context': {
      const course = await sessionCourse(context, session);
      const url = notebookUrl(options);
      return liveNotesResponseSchema.parse({
        course: { id: course.id, title: course.title.slice(0, 300) },
        lessons: course.lessons.filter(lesson => lesson.published).slice(0, lessonsLimit)
          .map(lesson => ({ id: lesson.id, title: lesson.title.slice(0, 300) })),
        ...(url ? { notebook_url: url } : {}),
      });
    }
    case 'list':
      return liveNotesResponseSchema.parse({ notes: await listNotes(context, await sessionCourse(context, session), operation) });
    case 'get': {
      const note = await getNote(context, await sessionCourse(context, session), operation.note_id);
      return liveNotesResponseSchema.parse({ note: await toLiveNoteDetail(context, note) });
    }
    case 'create':
      return liveNotesResponseSchema.parse({ note: await toLiveNoteDetail(context, await createNote(context, session, operation)) });
    case 'update': {
      const note = await updateNote(context, await sessionCourse(context, session), operation);
      return liveNotesResponseSchema.parse({ note: await toLiveNoteDetail(context, note) });
    }
    case 'delete': {
      await assertSessionCourseNote(context, await sessionCourse(context, session), operation.note_id);
      await notebookCall(() => deleteNotebookNote({ ...notebookScope(context), noteId: operation.note_id }));
      return liveNotesResponseSchema.parse({ deleted: true });
    }
    case 'assist':
      return liveNotesResponseSchema.parse({ assistant: { text: await assistNote(context, await sessionCourse(context, session), operation) } });
  }
}
