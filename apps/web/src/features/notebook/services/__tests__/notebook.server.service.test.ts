// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NoteService } from '@/features/courses/services/note.service'
import { ensureCourseEnrollmentScope } from '@/features/courses/services/course-enrollment.server.service'
import {
  createNotebookNote,
  deleteNotebookNote,
  updateNotebookNote,
} from '../notebook.server.service'

type Op = { method: string; args: unknown[] }
type Query = { table: string; ops: Op[] }

const db = vi.hoisted(() => ({
  queries: [] as Array<{ table: string; ops: Array<{ method: string; args: unknown[] }> }>,
  existing: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from(table: string) {
      const query = { table, ops: [] as Op[] }
      db.queries.push(query)
      const chain: Record<string | symbol, unknown> = new Proxy({}, {
        get(_target, prop) {
          if (prop === 'then') {
            return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
              Promise.resolve(respond(query)).then(resolve, reject)
          }
          if (prop === 'maybeSingle' || prop === 'single') return async () => respond(query)
          return (...args: unknown[]) => {
            query.ops.push({ method: String(prop), args })
            return chain
          }
        },
      })
      return chain
    },
  }),
}))
vi.mock('@/features/courses/services/note.service', () => ({
  NoteService: { createNote: vi.fn(), deleteNote: vi.fn(), getNotesByCourseWithClient: vi.fn() },
}))
vi.mock('@/features/courses/services/course-enrollment.server.service', () => ({
  ensureCourseEnrollmentScope: vi.fn(),
}))
vi.mock('@/features/courses/services/course-compendium.service', () => ({ loadOrderedLessons: vi.fn() }))
vi.mock('@/features/courses/services/course-compendium.builder', () => ({
  buildCompiledNotesHtml: vi.fn(),
  groupNotesByLesson: vi.fn(),
}))
vi.mock('@/features/courses/services/chat-note-provenance.server.service', () => ({
  persistChatNoteProvenance: vi.fn(),
  resolveChatNoteProvenance: vi.fn(),
}))
vi.mock('@/features/learning-paths/services/learning-path-dashboard.server', () => ({
  loadBusinessUserLearningPaths: vi.fn(),
}))

const user = 'user-1'
const org = 'org-1'
const course = 'course-1'
const lesson = 'lesson-1'
const note = 'note-1'

const detailRow = {
  note_id: note, note_title: 'Idea', note_content: '<p>Hola</p>', note_tags: ['Clase en vivo'],
  source_type: 'import', is_auto_generated: false, is_user_edited: false,
  created_at: '2026-12-13T18:00:00Z', updated_at: '2026-12-13T18:00:00Z',
  user_id: user, lesson_id: lesson, organization_id: org, enrollment_id: null, course_id: null,
  course_lessons: { lesson_id: lesson, lesson_title: 'Lección 1', course_modules: { course_id: course, courses: { id: course, title: 'IA', slug: 'ia' } } },
  compendium_course: null,
}

function respond(query: Query) {
  const methods = query.ops.map((op) => op.method)
  if (query.table === 'course_lessons') {
    return { data: { lesson_id: lesson, course_modules: { course_id: course } }, error: null }
  }
  if (query.table === 'user_lesson_notes') {
    if (methods.includes('update') || methods.includes('delete')) return { data: { note_id: note }, error: null }
    const select = String(query.ops.find((op) => op.method === 'select')?.args[0] ?? '')
    if (select.includes('course_lessons(')) return { data: detailRow, error: null }
    return { data: db.existing, error: null }
  }
  return { data: null, error: null }
}

const notesQuery = (method: 'update' | 'delete') =>
  db.queries.find((query) => query.table === 'user_lesson_notes' && query.ops.some((op) => op.method === method))
const opsOf = (query: Query | undefined) => (query?.ops ?? []).map((op) => [op.method, ...op.args])

const liveInput = {
  courseId: course,
  lessonId: lesson,
  title: 'Idea',
  content: '<p onclick="x()">Hola</p><script>alert(1)</script>',
  tags: ['Clase en vivo'],
  source: 'import' as const,
}
const attendee = { reason: 'live_session_attendee' as const, courseId: course }

beforeEach(() => {
  vi.clearAllMocks()
  db.queries.length = 0
  db.existing = null
  vi.mocked(NoteService.createNote).mockResolvedValue({ note_id: note } as never)
})

describe('apuntes de un asistente de la clase en vivo sin inscripción al curso', () => {
  it('guarda el apunte saneado sin inscripción y sin crear una inscripción', async () => {
    vi.mocked(ensureCourseEnrollmentScope).mockResolvedValue(null)
    const created = await createNotebookNote({ userId: user, organizationId: org, input: liveInput, verifiedCourseAccess: attendee })

    expect(NoteService.createNote).toHaveBeenCalledWith(user, lesson, {
      enrollment_id: null,
      note_content: '<p>Hola</p>',
      note_tags: ['Clase en vivo'],
      note_title: 'Idea',
      organization_id: org,
      source_type: 'import',
    })
    expect(created).toMatchObject({ noteId: note, lessonId: lesson, courseId: course })
    expect(db.queries.some((query) => query.table === 'user_course_enrollments')).toBe(false)
  })

  it('usa la inscripción legítima cuando el usuario sí tiene acceso al curso', async () => {
    vi.mocked(ensureCourseEnrollmentScope).mockResolvedValue({ enrollment_id: 'enrollment-1' } as never)
    await createNotebookNote({ userId: user, organizationId: org, input: liveInput, verifiedCourseAccess: attendee })
    expect(vi.mocked(NoteService.createNote).mock.calls[0][2].enrollment_id).toBe('enrollment-1')
  })

  it('sin acceso verificado el libro de apuntes sigue exigiendo acceso real al curso', async () => {
    vi.mocked(ensureCourseEnrollmentScope).mockResolvedValue(null)
    for (const verifiedCourseAccess of [undefined, { ...attendee, courseId: 'otro-curso' }]) {
      await expect(createNotebookNote({ userId: user, organizationId: org, input: liveInput, verifiedCourseAccess }))
        .rejects.toMatchObject({ status: 403 })
    }
    await expect(createNotebookNote({
      userId: user, organizationId: org, verifiedCourseAccess: attendee,
      input: { ...liveInput, source: 'chat', chatProvenance: { conversationId: 'c-1' } },
    })).rejects.toMatchObject({ status: 403 })
    expect(NoteService.createNote).not.toHaveBeenCalled()
  })

  it('edita su apunte sin inscripción acotado a enrollment_id nulo y a notas escritas por el usuario', async () => {
    db.existing = { note_id: note, lesson_id: lesson, enrollment_id: null, source_type: 'import', is_auto_generated: false }
    await updateNotebookNote({ userId: user, organizationId: org, noteId: note, input: { content: '<p>Nuevo</p><script>x</script>' } })
    const ops = opsOf(notesQuery('update'))
    expect(ops).toEqual(expect.arrayContaining([
      ['eq', 'note_id', note], ['eq', 'user_id', user], ['eq', 'organization_id', org],
      ['is', 'enrollment_id', null], ['eq', 'lesson_id', lesson], ['in', 'source_type', ['manual', 'chat', 'import']],
    ]))
    expect(ops.find((op) => op[0] === 'update')?.[1]).toMatchObject({ note_content: '<p>Nuevo</p>' })
    expect(ops.some((op) => op[0] === 'eq' && op[1] === 'enrollment_id')).toBe(false)
  })

  it('un apunte generado por SofLIA sin inscripción sigue sin poder editarse', async () => {
    db.existing = { note_id: note, lesson_id: lesson, enrollment_id: null, source_type: 'lesson_auto_note', is_auto_generated: true }
    await expect(updateNotebookNote({ userId: user, organizationId: org, noteId: note, input: { title: 'X' } }))
      .rejects.toMatchObject({ status: 404 })
    expect(notesQuery('update')).toBeUndefined()
  })

  it('con inscripción conserva el filtro por inscripción', async () => {
    db.existing = { note_id: note, lesson_id: lesson, enrollment_id: 'enrollment-1', source_type: 'manual', is_auto_generated: false }
    await updateNotebookNote({ userId: user, organizationId: org, noteId: note, input: { title: 'X' } })
    expect(opsOf(notesQuery('update'))).toEqual(expect.arrayContaining([
      ['eq', 'enrollment_id', 'enrollment-1'], ['in', 'source_type', ['manual', 'chat', 'import', 'lesson_auto_note']],
    ]))
  })

  it('elimina su apunte sin inscripción acotado a enrollment_id nulo', async () => {
    db.existing = { note_id: note, lesson_id: lesson, enrollment_id: null, source_type: 'import', is_auto_generated: false }
    await deleteNotebookNote({ userId: user, organizationId: org, noteId: note })
    const ops = opsOf(notesQuery('delete'))
    expect(ops).toEqual(expect.arrayContaining([
      ['eq', 'user_id', user], ['eq', 'organization_id', org], ['eq', 'lesson_id', lesson],
      ['is', 'enrollment_id', null], ['in', 'source_type', ['manual', 'chat', 'import']], ['eq', 'is_auto_generated', false],
    ]))

    db.queries.length = 0
    db.existing = { ...db.existing, enrollment_id: 'enrollment-1' }
    await deleteNotebookNote({ userId: user, organizationId: org, noteId: note })
    expect(opsOf(notesQuery('delete'))).toContainEqual(['eq', 'enrollment_id', 'enrollment-1'])
  })
})
