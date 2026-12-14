import 'server-only'

import { describeAiProviderError } from '@/lib/ai/ai-error'
import { getAiModelSettings } from '@/lib/ai/model-settings/ai-model-settings.server.service'
import { generateAiText } from '@/lib/ai/providers/ai-text-gateway.server'
import { scaleTimeoutForReasoning } from '@/lib/ai/providers/reasoning-budget'
import type { PromptModelProfile } from '@/lib/ai/prompts'
import type { AiTurn } from '@/lib/ai/providers'
import { normalizeNoteContentHtml } from '@/lib/notes/generated-note-html'
import { evaluatePromptInjectionRisk } from '@/lib/security/prompt-injection-detector'
import { logger } from '@/lib/utils/logger'

import { buildNotebookAssistantInstruction } from './notebook-assistant.prompt'
import { stripHtmlToText } from './notebook-enrichment.normalizer'

/**
 * Asistente SofLIA del libro de apuntes.
 *
 * Lo usan la ruta del cuaderno (`notes/[noteId]/assistant`) y los apuntes de la
 * clase en vivo desde Hub. Quien llama ya verificó que la nota pertenece al
 * usuario y a su organización; este servicio solo habla con el modelo.
 */

const NOTE_CONTEXT_MAX = 8_000
export const NOTEBOOK_ASSISTANT_HISTORY_MAX_TURNS = 8
const PROPOSED_CONTENT_MAX = 60_000

/**
 * Espera base y techo de la llamada al modelo.
 *
 * El techo lo fija el producto, no el proveedor: el usuario esta mirando el
 * panel del apunte esperando la respuesta. La base se amplia cuando el modelo
 * razona internamente (toda la familia `gemini-3.x` y los modelos de
 * razonamiento de OpenAI), porque en ellos el pensamiento ocurre ANTES del
 * primer caracter visible y una espera calibrada con modelos inmediatos aborta
 * la llamada a mitad de razonamiento.
 */
const BASE_AI_TIMEOUT_MS = 25_000
const MAX_AI_TIMEOUT_MS = 55_000

/** Mensaje al usuario cuando el proveedor de IA no pudo atender el turno. */
export const NOTEBOOK_ASSISTANT_UNAVAILABLE_MESSAGE =
  'SofLIA no pudo responder en este momento. Vuelve a intentarlo en unos segundos.'

/** Mensaje cuando el contenido no supera el escaneo de prompt injection. */
export const NOTEBOOK_ASSISTANT_BLOCKED_MESSAGE = 'No puedo procesar ese contenido.'

const TRUNCATED_PROPOSAL_REPLY =
  'La reescritura completa del apunte no cabe en una sola respuesta. ' +
  'Pídeme el cambio por secciones (por ejemplo, solo el resumen) y te lo propongo.'

export interface NotebookAssistantOutput {
  reply: string
  proposedContent: string | null
}

export type NotebookAssistantResult =
  | ({ kind: 'reply' } & NotebookAssistantOutput)
  | { kind: 'blocked' }
  | { kind: 'unavailable' }

export interface NotebookAssistantTurn {
  role: 'user' | 'assistant'
  content: string
}

/**
 * Parsea la salida JSON del modelo de forma defensiva. Si no es JSON válido,
 * degrada a mostrar el texto como respuesta sin propuesta de edición. El HTML
 * propuesto se normaliza/sanitiza (defensa en profundidad) antes de devolverlo.
 */
export function parseNotebookAssistantOutput(raw: string): NotebookAssistantOutput {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>
      const reply =
        typeof record.reply === 'string' && record.reply.trim()
          ? record.reply.trim()
          : 'Listo.'
      const proposedRaw =
        typeof record.proposedContent === 'string' &&
        record.proposedContent.trim()
          ? record.proposedContent.slice(0, PROPOSED_CONTENT_MAX)
          : null
      const proposedContent = proposedRaw
        ? normalizeNoteContentHtml(proposedRaw) || null
        : null
      return { proposedContent, reply }
    }
  } catch {
    // No era JSON: se trata como respuesta de texto plano.
  }
  return { proposedContent: null, reply: text || 'Listo.' }
}

/**
 * SofLIA lee el apunte y responde preguntas o sugiere mejoras (solo texto; el
 * usuario aplica los cambios). El contenido de la nota se enmarca como datos no
 * confiables y se escanea contra prompt injection junto con el mensaje.
 */
export async function askNotebookAssistant(params: {
  history?: NotebookAssistantTurn[]
  message: string
  note: { noteId: string; title: string; content: string }
}): Promise<NotebookAssistantResult> {
  const noteText = stripHtmlToText(params.note.content).slice(0, NOTE_CONTEXT_MAX)

  // El mensaje del usuario y el contenido de la nota son entradas no
  // confiables: se escanean juntos antes de llegar al modelo.
  const risk = evaluatePromptInjectionRisk({
    message: `${params.message}\n${noteText}`,
  })
  if (risk.action === 'block') return { kind: 'blocked' }

  const conversation: AiTurn[] = (params.history ?? [])
    .slice(-NOTEBOOK_ASSISTANT_HISTORY_MAX_TURNS)
    .map((turn) => ({
      parts: [{ text: turn.content, type: 'text' as const }],
      role: turn.role === 'assistant' ? 'assistant' : 'user',
    }))

  // El propósito ya está resuelto por el gateway; se lee aquí solo para
  // dimensionar la espera con el modelo REAL configurado en el panel, no con
  // el que hubiera cuando se escribió esta ruta.
  const settings = await getAiModelSettings('notebook_assistant')

  let result
  try {
    result = await generateAiText({
      circuitBreakerName: 'notebook_assistant',
      history: conversation,
      prompt: params.message,
      purpose: 'notebook_assistant',
      // No administrable: la respuesta se parsea como JSON obligatoriamente.
      responseAsJson: true,
      systemInstruction: (profile: PromptModelProfile) =>
        buildNotebookAssistantInstruction(profile, params.note.title, noteText),
      timeoutMs: scaleTimeoutForReasoning({
        baseTimeoutMs: BASE_AI_TIMEOUT_MS,
        maxTimeoutMs: MAX_AI_TIMEOUT_MS,
        model: settings.model,
        provider: settings.provider,
        thinkingLevel: settings.thinkingLevel,
      }),
    })
  } catch (aiError) {
    // Un fallo del proveedor (timeout, cuota, circuito abierto, credenciales)
    // NO es un error interno de la plataforma: quien llama responde 503 con un
    // mensaje accionable. Se registra con los metadatos que permiten distinguir
    // la causa sin adivinar. Nunca se registra el contenido del apunte.
    const details = describeAiProviderError(aiError)
    logger.error('Notebook assistant AI request failed', {
      apiStatus: details.apiStatus,
      error: details.message,
      httpStatus: details.httpStatus,
      model: settings.model,
      provider: settings.provider,
      reason: details.reason,
      thinkingLevel: settings.thinkingLevel,
    })
    return { kind: 'unavailable' }
  }

  const output = parseNotebookAssistantOutput(result.text)

  // Respuesta cortada por presupuesto de tokens: el HTML propuesto está a
  // medias y aplicarlo mutilaría el apunte. Se conserva la respuesta en texto
  // y se descarta la propuesta de edición.
  if (result.truncated && output.proposedContent) {
    logger.warn('Notebook assistant response truncated; edit proposal dropped', {
      maxOutputTokens: settings.maxOutputTokens,
      model: settings.model,
      noteId: params.note.noteId,
    })
    return { kind: 'reply', proposedContent: null, reply: TRUNCATED_PROPOSAL_REPLY }
  }

  return { kind: 'reply', ...output }
}
