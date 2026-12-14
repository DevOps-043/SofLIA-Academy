// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import { listNotebookNotes } from '../notebook-list.server.service'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))

function recordingClient(rows: Record<string, unknown>) {
  const ops: Array<[string, ...unknown[]]> = []
  const client = {
    from(table: string) {
      const chain: Record<string | symbol, unknown> = new Proxy({}, {
        get(_target, prop) {
          if (prop === 'then') {
            const data = table === 'user_lesson_notes' ? [rows] : table === 'course_modules' ? [{ course_lessons: [{ lesson_id: 'lesson-1' }] }] : []
            return (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve)
          }
          return (...args: unknown[]) => {
            if (table === 'user_lesson_notes') ops.push([String(prop), ...args])
            return chain
          }
        },
      })
      return chain
    },
  }
  return { client: client as never, ops }
}

describe('listado del libro de apuntes', () => {
  it('filtra por etiqueta exacta en note_tags y permite extractos de hasta 400 caracteres', async () => {
    const { client, ops } = recordingClient({
      note_id: 'note-1', note_title: 'Idea', note_content: `<p>${'a'.repeat(500)}</p>`, note_tags: ['Clase en vivo'],
      source_type: 'import', is_auto_generated: false, created_at: null, updated_at: null, user_id: 'user-1',
      lesson_id: 'lesson-1', organization_id: 'org-1', course_id: null, course_lessons: null, compendium_course: null,
    })
    const result = await listNotebookNotes({
      client, organizationId: 'org-1', previewLength: 1000, userId: 'user-1',
      filters: { courseId: 'course-1', tag: ' Clase en vivo ', limit: 100 },
    })
    expect(ops).toContainEqual(['contains', 'note_tags', '["Clase en vivo"]'])
    expect(ops).toEqual(expect.arrayContaining([['eq', 'user_id', 'user-1'], ['eq', 'organization_id', 'org-1']]))
    expect(result.notes[0].contentPreview).toHaveLength(400)
  })

  it('sin etiqueta ni longitud conserva el comportamiento del libro de apuntes', async () => {
    const { client, ops } = recordingClient({
      note_id: 'note-1', note_title: 'Idea', note_content: `<p>${'a'.repeat(500)}</p>`, note_tags: [],
      source_type: 'manual', is_auto_generated: false, created_at: null, updated_at: null, user_id: 'user-1',
      lesson_id: 'lesson-1', organization_id: 'org-1', course_id: null, course_lessons: null, compendium_course: null,
    })
    const result = await listNotebookNotes({ client, organizationId: 'org-1', userId: 'user-1', filters: {} })
    expect(ops.some(([method]) => method === 'contains')).toBe(false)
    expect(result.notes[0].contentPreview).toHaveLength(240)
  })
})
