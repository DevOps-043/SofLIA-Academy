import { NextResponse } from 'next/server'
import { z } from 'zod'

import { fetchNotebookNote } from '@/features/notebook/services/notebook.server.service'
import {
  askNotebookAssistant,
  NOTEBOOK_ASSISTANT_BLOCKED_MESSAGE,
  NOTEBOOK_ASSISTANT_HISTORY_MAX_TURNS,
  NOTEBOOK_ASSISTANT_UNAVAILABLE_MESSAGE,
} from '@/features/notebook/services/notebook-assistant.server.service'
import { logger } from '@/lib/utils/logger'

import { notebookErrorResponse, resolveNotebookAuth } from '../../../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const assistantSchema = z.object({
  message: z.string().trim().min(1).max(2_000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(4_000),
      }),
    )
    .max(NOTEBOOK_ASSISTANT_HISTORY_MAX_TURNS)
    .optional(),
})

/**
 * SofLIA lee el apunte y responde preguntas o sugiere mejoras (Fase 1: solo
 * texto; el usuario aplica los cambios). La conversación con el modelo vive en
 * `askNotebookAssistant`, compartida con los apuntes de la clase en vivo.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ orgSlug: string; noteId: string }> },
) {
  try {
    const { orgSlug, noteId } = await params
    const auth = await resolveNotebookAuth(orgSlug)
    if (auth instanceof NextResponse) return auth

    const parsedBody = assistantSchema.safeParse(
      await request.json().catch(() => null),
    )
    if (!parsedBody.success) {
      return NextResponse.json({ error: 'Petición inválida.' }, { status: 422 })
    }
    const { message, history = [] } = parsedBody.data

    const note = await fetchNotebookNote({
      userId: auth.userId,
      organizationId: auth.organizationId,
      noteId,
    })

    const result = await askNotebookAssistant({
      history,
      message,
      note: { content: note.content, noteId, title: note.title },
    })

    if (result.kind === 'blocked') {
      return NextResponse.json(
        { error: NOTEBOOK_ASSISTANT_BLOCKED_MESSAGE },
        { status: 422 },
      )
    }
    if (result.kind === 'unavailable') {
      // El fallo del proveedor ya quedó registrado; el panel muestra un
      // mensaje accionable en lugar de "Error interno del servidor".
      return NextResponse.json(
        { success: false, error: NOTEBOOK_ASSISTANT_UNAVAILABLE_MESSAGE },
        { headers: { 'Cache-Control': 'no-store' }, status: 503 },
      )
    }

    return NextResponse.json(
      { proposedContent: result.proposedContent, reply: result.reply },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    logger.error('Notebook assistant error', {
      error: error instanceof Error ? error.message : error,
    })
    return notebookErrorResponse(error, 'assistant POST')
  }
}
