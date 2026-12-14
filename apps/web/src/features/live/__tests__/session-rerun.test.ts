// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { administrationClient, administrationContext, administrationDatabase, future, qa, qaId, seedAdministration } from './session-administration.fixture';
import { readRerunOptions, rerunSession, RERUN_TEMPLATE_UNAVAILABLE } from '../services/session-rerun.service';
import { scheduleSession } from '../services/schedule.service';
import { scheduleHybridTemplate } from '../hybrid-publications.server';
import { readCourseSchedulingGuide } from '../services/scheduling-guide.service';
import type { LiveContext } from '../server';

const mocked = vi.hoisted(() => ({ client: undefined as unknown }));
// liveActorContext construye la identidad del autor con el cliente de servicio.
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => mocked.client }));
// Crear el aula llama a Zoom: se sustituye por una inserción directa con el id de la solicitud.
vi.mock('../services/schedule.service', () => ({ scheduleSession: vi.fn() }));
vi.mock('../hybrid-publications.server', () => ({ scheduleHybridTemplate: vi.fn() }));
vi.mock('../services/scheduling-guide.service', () => ({ readCourseSchedulingGuide: vi.fn() }));

let db: PGlite;
const standardCourse = qaId(80), pastSession = qaId(81), team = qaId(82), deletedTeam = qaId(83), banned = qaId(84);
const request = qaId(90), currentPublication = qaId(91);

async function insertSession(context: LiveContext, id: string, course: string, title: string, startsAt: string, minutes: number) {
  await db.query(`insert into live_sessions(id,organization_id,course_id,instructor_id,title,starts_at,duration_minutes,video_provider)
    values($1,$2,$3,$4,$5,$6,$7,'zoom-video') on conflict (id) do nothing`, [id, qa.org, course, context.userId, title, startsAt, minutes]);
  return (await db.query('select * from live_sessions where id=$1', [id])).rows[0];
}
const writes = async () => (await db.query('select session_id,source_session_id,requested_by,instructor_id from live_session_reruns')).rows;

beforeAll(async () => { db = await administrationDatabase(); mocked.client = administrationClient(db); }, 60000);
afterAll(async () => db?.close());
beforeEach(async () => {
  await seedAdministration(db);
  await db.exec('reset role; truncate live_session_reruns, live_session_audiences');
  await db.query("insert into courses(id,instructor_id,title) values($1,$2,'Curso normal QA')", [standardCourse, qa.teacher]);
  await db.query(`insert into live_sessions(id,organization_id,course_id,instructor_id,title,description,starts_at,duration_minutes,status,session_type,video_provider)
    values($1,$2,$3,$4,'Clase de repaso','Repaso guiado',now()-interval '7 days',75,'ended','webinar','zoom-video')`,
  [pastSession, qa.org, standardCourse, qa.teacher]);
  await db.query("insert into users(id,display_name,is_banned) values($1,'Cuenta bloqueada',true)", [banned]);
  await db.query("insert into organization_users values($1,$2,'member','active')", [qa.org, banned]);
  await db.query("insert into organization_nodes values($1,$2,'Equipo QA','team')", [team, qa.org]);
  await db.exec('set role service_role');
  vi.mocked(scheduleSession).mockReset().mockImplementation(async (context, body) => {
    const input = body as { request_id: string; course_id: string; title: string; starts_at: string; duration_minutes: number };
    return { session: await insertSession(context, input.request_id, input.course_id, input.title, input.starts_at, input.duration_minutes) } as never;
  });
  vi.mocked(scheduleHybridTemplate).mockReset().mockImplementation(async (context, params) =>
    ({ session: await insertSession(context, params.requestId, qa.course, 'Actividad de aula sintética', params.startsAt, 90) }) as never);
  vi.mocked(readCourseSchedulingGuide).mockReset().mockResolvedValue({
    kind: 'hybrid', courseId: qa.course, publicationId: currentPublication, revision: 2, enabled: true, isAdmin: false,
    canSchedule: true, hasMoreSessions: false, sessions: [],
    templates: [{ id: qa.template, title: 'Taller aprobado', minutes: 90, sessionId: qa.session, reservation: null }],
  });
});

async function customAudience() {
  await db.exec('reset role');
  // Alumno vigente, cuenta bloqueada, persona de otra empresa y un equipo eliminado.
  await db.query("insert into live_session_audiences(session_id,mode,user_ids,team_ids,revision) values($1,'selected',$2,$3,1)",
    [pastSession, [qa.learner, banned, qa.outsider], [team, deletedTeam]]);
  await db.exec('set role service_role');
}

describe('opciones de reprogramación', () => {
  it('el autor reprograma como sí mismo y ve cuántas personas entrarían', async () => {
    expect(await readRerunOptions(administrationContext(db, qa.teacher), pastSession)).toEqual({
      kind: 'standard', canRerun: true, reason: null, delegated: false, instructorName: 'Anterior QA', titleEditable: true,
      source: { title: 'Clase de repaso', duration_minutes: 75, session_type: 'webinar' },
      audience: null, totals: { course: 0, organization: 3 }, editions: [], // sin el instructor ni la cuenta bloqueada
    });
  });

  it('un administrador que no es autor puede reprogramar en nombre del autor', async () => {
    expect(await readRerunOptions(administrationContext(db, qa.admin), pastSession))
      .toMatchObject({ kind: 'standard', canRerun: true, delegated: true, instructorName: 'Anterior QA' });
  });

  it('oculta la sesión a quien no la imparte ni la administra', async () => {
    await expect(readRerunOptions(administrationContext(db, qa.learner), pastSession)).rejects.toMatchObject({ status: 403 });
    await expect(readRerunOptions(administrationContext(db, qa.next), pastSession)).rejects.toMatchObject({ status: 404 });
    await expect(readRerunOptions(administrationContext(db, qa.outsider, qa.otherOrg), pastSession)).rejects.toMatchObject({ status: 404 });
  });

  it('un taller híbrido usa la plantilla vigente y avisa si ya no existe', async () => {
    expect(await readRerunOptions(administrationContext(db, qa.admin), qa.session)).toMatchObject({
      kind: 'hybrid', canRerun: true, delegated: true, titleEditable: false, source: { title: 'Taller aprobado', duration_minutes: 90 },
    });
    vi.mocked(readCourseSchedulingGuide).mockRejectedValueOnce(new Error('sin guía'));
    expect(await readRerunOptions(administrationContext(db, qa.admin), qa.session)).toMatchObject({ canRerun: false, reason: 'template_unavailable' });
  });
});

describe('reprogramación delegada por un administrador', () => {
  it('crea la sesión a cargo del autor, registra quién la pidió y abre el acceso a la organización', async () => {
    const { result, scheduler, delegated } = await rerunSession(administrationContext(db, qa.admin), pastSession,
      { request_id: request, starts_at: future, audience: 'organization' }, { calendar: false });
    expect(delegated).toBe(true);
    expect(scheduler.userId).toBe(qa.teacher);
    expect(vi.mocked(scheduleSession).mock.calls[0][0].userId).toBe(qa.teacher);
    expect(result).toMatchObject({ session: { id: request, instructor_id: qa.teacher }, audience: 'organization' });
    expect(await writes()).toEqual([{ session_id: request, source_session_id: pastSession, requested_by: qa.admin, instructor_id: qa.teacher }]);
    expect((await db.query('select mode from live_session_audiences where session_id=$1', [request])).rows).toEqual([{ mode: 'organization' }]);
    const options = await readRerunOptions(administrationContext(db, qa.admin), pastSession);
    expect(options.editions).toEqual([expect.objectContaining({ id: request, status: 'scheduled' })]);
  });

  it('no envía invitaciones de calendario en nombre del instructor', async () => {
    await expect(rerunSession(administrationContext(db, qa.admin), pastSession, { request_id: request, starts_at: future }, { calendar: true }))
      .rejects.toMatchObject({ status: 400 });
    expect(scheduleSession).not.toHaveBeenCalled();
  });

  it('se detiene si el autor ya no es instructor habilitado', async () => {
    await db.exec('reset role');
    await db.query('delete from organization_instructors where user_id=$1', [qa.teacher]);
    await db.exec('set role service_role');
    await expect(rerunSession(administrationContext(db, qa.admin), pastSession, { request_id: request, starts_at: future }, { calendar: false }))
      .rejects.toMatchObject({ status: 409 });
    expect(scheduleSession).not.toHaveBeenCalled();
  });

  it('reprograma un taller híbrido con la publicación aprobada vigente', async () => {
    const { result } = await rerunSession(administrationContext(db, qa.admin), qa.session,
      { request_id: request, starts_at: future, audience: 'organization' }, { calendar: false });
    expect(scheduleHybridTemplate).toHaveBeenCalledWith(expect.objectContaining({ userId: qa.next }), expect.objectContaining({
      publicationId: currentPublication, templateId: qa.template, requestId: request, startsAt: future,
    }));
    expect(result.session).toMatchObject({ id: request, instructor_id: qa.next });
    expect(await writes()).toEqual([expect.objectContaining({ source_session_id: qa.session, requested_by: qa.admin, instructor_id: qa.next })]);
  });

  it('no reprograma un taller cuya plantilla ya no está aprobada', async () => {
    vi.mocked(readCourseSchedulingGuide).mockResolvedValue({ kind: 'hybrid', courseId: qa.course, publicationId: currentPublication,
      revision: 3, enabled: true, isAdmin: false, canSchedule: true, hasMoreSessions: false, sessions: [], templates: [] });
    await expect(rerunSession(administrationContext(db, qa.admin), qa.session, { request_id: request, starts_at: future }, { calendar: false }))
      .rejects.toMatchObject({ status: 409, code: RERUN_TEMPLATE_UNAVAILABLE });
    expect(scheduleHybridTemplate).not.toHaveBeenCalled();
  });

  it('rechaza a un instructor que no es autor ni administrador', async () => {
    await db.exec('reset role');
    await db.query('update live_sessions set instructor_id=$1 where id=$2', [qa.next, pastSession]);
    await db.exec('set role service_role');
    expect(await readRerunOptions(administrationContext(db, qa.next), pastSession)).toMatchObject({ canRerun: false, reason: 'forbidden' });
    await expect(rerunSession(administrationContext(db, qa.next), pastSession, { request_id: request, starts_at: future }, { calendar: false }))
      .rejects.toMatchObject({ status: 403 });
  });
});

describe('participantes de la nueva edición', () => {
  it('copia solo los participantes vigentes', async () => {
    await customAudience();
    const { result } = await rerunSession(administrationContext(db, qa.teacher), pastSession, { request_id: request, starts_at: future }, { calendar: false });
    expect(result).toMatchObject({ audience: 'copied', dropped: 3 });
    const { rows } = await db.query('select mode,user_ids,team_ids,revision from live_session_audiences where session_id=$1', [request]);
    expect(rows).toEqual([{ mode: 'selected', user_ids: [qa.learner], team_ids: [team], revision: 1 }]);
  });

  it('es idempotente al reintentar la misma solicitud', async () => {
    await customAudience();
    const context = administrationContext(db, qa.teacher);
    await rerunSession(context, pastSession, { request_id: request, starts_at: future }, { calendar: false });
    const retry = await rerunSession(context, pastSession, { request_id: request, starts_at: future }, { calendar: false });
    expect(retry.result).toMatchObject({ audience: 'copied', dropped: 0 });
    expect((await db.query('select revision from live_session_audiences where session_id=$1', [request])).rows).toEqual([{ revision: 1 }]);
    expect(await writes()).toHaveLength(1);
  });

  it('deja el acceso del curso cuando se elige', async () => {
    await customAudience();
    const { result } = await rerunSession(administrationContext(db, qa.teacher), pastSession,
      { request_id: request, starts_at: future, audience: 'course' }, { calendar: false });
    expect(result).toMatchObject({ audience: 'course', dropped: 0 });
    expect((await db.query('select 1 from live_session_audiences where session_id=$1', [request])).rows).toHaveLength(0);
  });

  it('valida fecha futura y no acepta campos ajenos al contrato', async () => {
    const context = administrationContext(db, qa.teacher);
    await expect(rerunSession(context, pastSession, { request_id: request, starts_at: '2020-01-01T10:00:00Z' }, { calendar: false })).rejects.toThrow();
    await expect(rerunSession(context, pastSession, { request_id: request, starts_at: future, course_id: qa.course }, { calendar: false })).rejects.toThrow();
    expect(scheduleSession).not.toHaveBeenCalled();
  });
});
