// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { generateAiText } from '@/lib/ai/providers/ai-text-gateway.server';
import { readWorkspace } from '../workspace.service';
import { readTutorAssets } from '../studio-tutor-assets.server';
import { clipStudioTutorAnswer, runStudioTutor, splitStudioTutorScreen, studioTutorAcademicContext } from '../studio-tutor.server';
import { applyStudioCommand, emptyStudioState, type StudioActor } from '../live-studio-domain';
import {
  STUDIO_TUTOR_DISABLED, STUDIO_TUTOR_SCREEN_HEADING, STUDIO_TUTOR_SETTINGS_HEADER, studioCommandSchema, studioStateSchema, type StudioState,
} from '../live-studio.contract';
import { projectStudioResponse } from '../studio-response';
import type { LiveContext } from '../server';
import type { LiveSession } from '../types';

vi.mock('@/lib/ai/providers/ai-text-gateway.server', () => ({ generateAiText: vi.fn() }));
vi.mock('../workspace.service', () => ({ readWorkspace: vi.fn() }));
vi.mock('../studio-tutor-assets.server', () => ({ readTutorAssets: vi.fn() }));

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const teacher: StudioActor = { id: id(1), name: 'Docente', canManage: true, courseId: id(2), status: 'live' };
const pupil: StudioActor = { ...teacher, id: id(3), name: 'Alumno', canManage: false };
const now = '2026-12-13T18:00:00.000Z';
const session = { id: id(4), course_id: id(2), title: 'Clase de prueba', description: '', status: 'live', starts_at: now } as LiveSession;
const workspace = (canManage: boolean) => ({ session, can_manage: canManage, policy: { version: 1, ai_enabled: true }, consent: { policy_version: 1, ai_enabled: true } });

type Tables = Record<string, unknown>;
/** Supabase simulado por tabla: cada consulta resuelve los datos vigentes de su tabla. */
function database(tables: Tables, rpc = vi.fn(async () => ({ data: true, error: null }))) {
  const from = (table: string) => {
    const result = () => ({ data: tables[table] ?? null, error: null });
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'in', 'not', 'order', 'limit']) query[method] = () => query;
    query.maybeSingle = async () => result();
    query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
    return query;
  };
  return { context: { orgId: id(5), userId: pupil.id, db: { from, rpc } } as unknown as LiveContext, rpc };
}

function preparedState(): StudioState {
  const state = emptyStudioState();
  state.scenes = [{ id: id(41), name: 'Lámina 1', kind: 'slide', title: 'Prompts', description: 'Qué es un prompt' }];
  state.active_scene_id = id(41);
  state.practices = [{ id: id(40), title: 'Caso guiado', instructions: 'Resuelve el caso' }];
  state.quizzes = [{ id: id(42), question: '¿Qué es un prompt?', options: ['Una orden', 'Un modelo'], correct: 1 }];
  state.active_quiz_id = id(42);
  state.engine_preparation = {
    minutes: 60,
    blocks: [
      { id: 'apertura', purpose: 'Comprender qué es un prompt', minutes: 20, explanation: 'GUION RESERVADO', activity: 'ACTIVIDAD RESERVADA', criteria: ['CRITERIO RESERVADO'], practice_ids: [id(40)] },
      { id: 'aplicacion', purpose: 'Aplicar prompts en casos reales', minutes: 40, explanation: 'GUION RESERVADO DOS', activity: 'ACTIVIDAD RESERVADA DOS', criteria: ['CRITERIO RESERVADO DOS'], practice_ids: [] },
    ],
    speaker_notes: [{ scene_id: id(41), content: 'NOTA RESERVADA DEL PONENTE' }],
  };
  return studioStateSchema.parse(state);
}

function publicState(soflia?: boolean): StudioState {
  const state = emptyStudioState();
  if (soflia !== undefined) state.moderation.soflia = soflia;
  state.messages = [{ id: id(6), user_id: pupil.id, author: 'Alumno', instructor: false, content: '@SofLIA ¿qué es un prompt?', question: true, room_id: null, created_at: now }];
  return state;
}

function promptOf(call = 0) {
  const args = vi.mocked(generateAiText).mock.calls[call][0] as { prompt: { text: string }[]; systemInstruction: string };
  return { payload: JSON.parse(args.prompt[0].text), raw: args.prompt[0].text, system: args.systemInstruction };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readTutorAssets).mockResolvedValue({ parts: [], included: [], unavailable: [] });
  vi.mocked(generateAiText).mockResolvedValue({ text: 'Una explicación' } as never);
});

describe('interruptor de SofLIA en el chat grupal', () => {
  it('el comando de moderación acepta el ajuste opcional y conserva la decisión si un Hub anterior lo omite', () => {
    expect(studioCommandSchema.safeParse({ type: 'moderation', locked: false, reactions: true, soflia: 'si' }).success).toBe(false);
    let state = applyStudioCommand(emptyStudioState(), { type: 'moderation', locked: false, reactions: true, soflia: true }, teacher, id(7), now, () => id(8));
    expect(state.moderation.soflia).toBe(true);
    state = applyStudioCommand(state, { type: 'moderation', locked: true, reactions: false }, teacher, id(9), now, () => id(10));
    expect(state.moderation).toMatchObject({ locked: true, reactions: false, soflia: true });
    expect(() => applyStudioCommand(state, { type: 'moderation', locked: false, reactions: true, soflia: false }, pupil, id(11), now, () => id(12))).toThrow('permisos');
  });

  it('los estados persistidos sin el ajuste siguen siendo válidos y no lo agregan por defecto', () => {
    const parsed = studioStateSchema.parse(emptyStudioState());
    expect(parsed.moderation).not.toHaveProperty('soflia');
  });

  it('solo entrega el ajuste a clientes que negocian la cabecera, en ambas proyecciones', () => {
    expect(STUDIO_TUTOR_SETTINGS_HEADER).toBe('X-Soflia-Studio-Tutor-Settings');
    const state = publicState(true);
    const response = { snapshot: { session_id: session.id, user_id: pupil.id, can_manage: false, title: 'Clase', server_time: now, state, asset_urls: {} } };
    const legacyModeration = z.object({ locked: z.boolean(), reactions: z.boolean(), message_interval_seconds: z.number(), restrictions: z.record(z.string(), z.string()) }).strict();
    const participation = projectStudioResponse(response, { participation: true }).snapshot!.state.moderation;
    expect(legacyModeration.safeParse(participation).success).toBe(true);
    expect(projectStudioResponse(response).snapshot!.state.moderation).toEqual({ locked: false, reactions: true, restrictions: {} });
    expect(projectStudioResponse(response, { participation: true, tutorSettings: true }).snapshot!.state.moderation).toMatchObject({ soflia: true });
    expect(state.moderation.soflia).toBe(true);
  });

  it('solo entrega el aviso sonoro del reloj a clientes que negocian su cabecera', () => {
    const state = { ...publicState(false), clock: { mode: 'timer' as const, seconds: 60, running: true, alarm: true, updated_at: now } };
    const response = { snapshot: { session_id: session.id, user_id: pupil.id, can_manage: false, title: 'Clase', server_time: now, state, asset_urls: {} } };
    expect(projectStudioResponse(response, { participation: true }).snapshot!.state.clock).toEqual({ mode: 'timer', seconds: 60, running: true, updated_at: now });
    expect(projectStudioResponse(response).snapshot!.state.clock).not.toHaveProperty('alarm');
    expect(projectStudioResponse(response, { participation: true, clockAlarm: true }).snapshot!.state.clock).toMatchObject({ alarm: true });
  });

  it('niega la mención pública del participante si el instructor no habilitó a SofLIA, sin reclamar turno ni consultar IA', async () => {
    for (const soflia of [undefined, false]) {
      const { context, rpc } = database({ live_studio_state: { state: publicState(soflia) } });
      await expect(runStudioTutor(context, session, publicState(soflia), pupil, { type: 'soflia_public', post_id: id(6) }))
        .rejects.toMatchObject({ status: 403, message: STUDIO_TUTOR_DISABLED });
      expect(rpc).not.toHaveBeenCalled();
    }
    expect(readWorkspace).not.toHaveBeenCalled();
    expect(generateAiText).not.toHaveBeenCalled();
  });

  it('responde en público cuando está habilitada y el instructor no depende del interruptor', async () => {
    vi.mocked(readWorkspace).mockResolvedValue(workspace(false) as never);
    const enabled = database({ live_studio_state: { state: publicState(true) } });
    await expect(runStudioTutor(enabled.context, session, publicState(true), pupil, { type: 'soflia_public', post_id: id(6) })).resolves.toBeUndefined();
    expect(enabled.rpc.mock.calls.map(call => (call as unknown as [string, { p_action: string }])[1].p_action)).toEqual(['claim', 'complete']);

    vi.mocked(readWorkspace).mockResolvedValue(workspace(true) as never);
    const instructorState = publicState();
    instructorState.messages[0] = { ...instructorState.messages[0], user_id: teacher.id, instructor: true };
    const instructor = database({ live_studio_state: { state: instructorState } });
    await expect(runStudioTutor(instructor.context, session, instructorState, teacher, { type: 'soflia_public', post_id: id(6) })).resolves.toBeUndefined();
    expect(promptOf(1).payload.contexto).not.toHaveProperty('guíaDelInstructor');
  });

  it('descarta la respuesta pública si el instructor deshabilita a SofLIA durante la generación', async () => {
    vi.mocked(readWorkspace).mockResolvedValue(workspace(false) as never);
    const tables: Tables = { live_studio_state: { state: publicState(true) } };
    const { context, rpc } = database(tables);
    vi.mocked(generateAiText).mockImplementation(async () => {
      tables.live_studio_state = { state: publicState(false) };
      return { text: 'Una explicación' } as never;
    });
    await expect(runStudioTutor(context, session, publicState(true), pupil, { type: 'soflia_public', post_id: id(6) }))
      .rejects.toMatchObject({ status: 403, message: STUDIO_TUTOR_DISABLED });
    expect(rpc.mock.calls.map(call => (call as unknown as [string, { p_action: string }])[1].p_action)).toEqual(['claim', 'release']);
  });

  it('no condiciona el tutor individual al interruptor del chat', async () => {
    vi.mocked(readWorkspace).mockResolvedValue(workspace(false) as never);
    const state = publicState(false);
    const { context } = database({ live_studio_state: { state } });
    await expect(runStudioTutor(context, session, state, pupil, { type: 'soflia_private', question: '¿Qué es un prompt?', history: [] }))
      .resolves.toBe('Una explicación');
  });
});

describe('contexto del tutor individual', () => {
  const lessons = (count: number, offset = 0) => Array.from({ length: count }, (_, index) => ({
    lesson_id: id(100 + offset + index), lesson_title: `Lección ${offset + index + 1}`, lesson_order_index: index, is_published: true,
  }));

  it('incluye curso, lecciones en orden y solo la orientación de la guía, sin guion, notas, criterios ni claves', async () => {
    vi.mocked(readWorkspace).mockResolvedValue(workspace(false) as never);
    const state = preparedState();
    const live = { ...session, starts_at: new Date(Date.now() - 25 * 60_000).toISOString() };
    const { context } = database({
      live_studio_state: { state },
      courses: { id: id(2), title: 'IA aplicada', description: 'Curso para equipos de negocio' },
      course_modules: [
        { module_order_index: 2, course_lessons: lessons(45, 10) },
        { module_order_index: 1, course_lessons: [...lessons(2), { lesson_id: id(99), lesson_title: 'Borrador', lesson_order_index: 9, is_published: false }] },
      ],
    });
    const screen = 'Lámina con el título Prompts y una lista de ejemplos.';
    const question = `¿Qué significa lo que estoy viendo?\n\n${STUDIO_TUTOR_SCREEN_HEADING}\n${screen}`;
    await expect(runStudioTutor(context, live, state, pupil, { type: 'soflia_private', question, history: [] })).resolves.toBe('Una explicación');

    const { payload, raw, system } = promptOf();
    expect(payload.pregunta).toBe('¿Qué significa lo que estoy viendo?');
    expect(payload.transmisiónActual).toBe(screen);
    expect(payload.conversaciónAudiovisual).toContain('transmisiónActual');
    expect(payload.contexto.curso).toMatchObject({ título: 'IA aplicada', descripción: 'Curso para equipos de negocio', leccionesNoListadas: 7 });
    expect(payload.contexto.curso.lecciones).toHaveLength(40);
    expect(payload.contexto.curso.lecciones.slice(0, 3)).toEqual(['Lección 1', 'Lección 2', 'Lección 11']);
    expect(payload.contexto.guíaDelInstructor.bloques).toEqual([
      { orden: 1, objetivo: 'Comprender qué es un prompt', minutos: 20, actividades: ['Caso guiado'] },
      { orden: 2, objetivo: 'Aplicar prompts en casos reales', minutos: 40, actividades: [], enCursoSegúnHorario: true },
    ]);
    expect(raw).not.toMatch(/RESERVAD|Borrador|"correct"/);
    expect(payload.contexto.quizActivo).toEqual({ pregunta: '¿Qué es un prompt?', opciones: ['Una orden', 'Un modelo'] });
    expect(system).toContain('reservada');
    expect(system).toContain('no reveles respuestas de evaluaciones');
    expect(system).toContain('transmisiónActual');
    expect(system).toContain('enlace Markdown');
    expect(readTutorAssets).toHaveBeenCalledWith(context, session.id, state, `¿Qué significa lo que estoy viendo?\n${screen}`);
  });

  it('no agrega curso ni guía al contexto del chat público ni a sesiones sin preparación', () => {
    const state = preparedState();
    const publicContext = studioTutorAcademicContext(session, state);
    expect(publicContext).not.toHaveProperty('curso');
    expect(publicContext).not.toHaveProperty('guíaDelInstructor');
    expect(studioTutorAcademicContext(session, emptyStudioState(), undefined, { guide: true })).not.toHaveProperty('guíaDelInstructor');
  });

  it('separa la descripción de la transmisión y rechaza consultas que solo traen la descripción', async () => {
    expect(splitStudioTutorScreen('Hola')).toEqual({ question: 'Hola' });
    expect(splitStudioTutorScreen(`Hola\n\n${STUDIO_TUTOR_SCREEN_HEADING}\n`)).toEqual({ question: 'Hola' });
    expect(splitStudioTutorScreen(`Hola\n\n${STUDIO_TUTOR_SCREEN_HEADING}\nPantalla`)).toEqual({ question: 'Hola', screen: 'Pantalla' });
    const { context } = database({});
    await expect(runStudioTutor(context, session, emptyStudioState(), pupil, { type: 'soflia_private', question: `${STUDIO_TUTOR_SCREEN_HEADING}\nPantalla`, history: [] }))
      .rejects.toMatchObject({ status: 400 });
    expect(readWorkspace).not.toHaveBeenCalled();
  });

  it('recorta la respuesta sin partir enlaces Markdown ni direcciones', () => {
    expect(clipStudioTutorAnswer('  Corta  ')).toBe('Corta');
    const prefix = 'a'.repeat(1780);
    expect(clipStudioTutorAnswer(`${prefix} [Guía](https://soflia.ai/una/ruta/larga)`)).toBe(prefix);
    expect(clipStudioTutorAnswer(`${prefix} https://soflia.ai/una/ruta/larga`)).toBe(prefix);
    const kept = `Consulta [Guía](https://soflia.ai/guia) ${'b'.repeat(1900)}`;
    expect(clipStudioTutorAnswer(kept)).toHaveLength(1800);
    expect(clipStudioTutorAnswer(kept)).toContain('[Guía](https://soflia.ai/guia)');
  });
});
