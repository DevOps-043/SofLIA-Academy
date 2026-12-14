// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { generateAiText } from '@/lib/ai/providers/ai-text-gateway.server'
import { evaluatePromptInjectionRisk } from '@/lib/security/prompt-injection-detector'
import { askNotebookAssistant } from '../notebook-assistant.server.service'

vi.mock('@/lib/ai/providers/ai-text-gateway.server', () => ({ generateAiText: vi.fn() }))
vi.mock('@/lib/ai/model-settings/ai-model-settings.server.service', () => ({
  getAiModelSettings: vi.fn(async () => ({ maxOutputTokens: 2048, model: 'gemini-test', provider: 'google', thinkingLevel: 'low' })),
}))
vi.mock('@/lib/ai/providers/reasoning-budget', () => ({ scaleTimeoutForReasoning: () => 25_000 }))
vi.mock('@/lib/security/prompt-injection-detector', () => ({ evaluatePromptInjectionRisk: vi.fn() }))
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const note = { noteId: 'note-1', title: 'Idea', content: '<p>Contenido del apunte</p>' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(evaluatePromptInjectionRisk).mockReturnValue({ action: 'allow' } as never)
})

describe('asistente SofLIA del libro de apuntes', () => {
  it('escanea mensaje y apunte juntos y no llama al modelo si se bloquean', async () => {
    vi.mocked(evaluatePromptInjectionRisk).mockReturnValue({ action: 'block' } as never)
    await expect(askNotebookAssistant({ message: 'Resume', note })).resolves.toEqual({ kind: 'blocked' })
    expect(evaluatePromptInjectionRisk).toHaveBeenCalledWith({ message: 'Resume\nContenido del apunte' })
    expect(generateAiText).not.toHaveBeenCalled()
  })

  it('usa el propósito notebook_assistant con salida JSON y parsea la respuesta', async () => {
    vi.mocked(generateAiText).mockResolvedValue({ text: '```json\n{"reply":"Hecho","proposedContent":"<p>Mejor</p>"}\n```', truncated: false } as never)
    const result = await askNotebookAssistant({ message: 'Mejora', note, history: [{ role: 'assistant', content: 'Hola' }] })
    expect(result).toMatchObject({ kind: 'reply', reply: 'Hecho' })
    expect(result.kind === 'reply' && result.proposedContent).toContain('Mejor')
    expect(generateAiText).toHaveBeenCalledWith(expect.objectContaining({
      purpose: 'notebook_assistant', responseAsJson: true, prompt: 'Mejora',
      history: [{ role: 'assistant', parts: [{ type: 'text', text: 'Hola' }] }],
    }))
  })

  it('descarta la propuesta truncada y responde unavailable si el proveedor falla', async () => {
    vi.mocked(generateAiText).mockResolvedValueOnce({ text: '{"reply":"Hecho","proposedContent":"<p>Media</p>"}', truncated: true } as never)
    const truncated = await askNotebookAssistant({ message: 'Mejora', note })
    expect(truncated).toMatchObject({ kind: 'reply', proposedContent: null })

    vi.mocked(generateAiText).mockRejectedValueOnce(new Error('timeout'))
    await expect(askNotebookAssistant({ message: 'Resume', note })).resolves.toEqual({ kind: 'unavailable' })
  })
})
