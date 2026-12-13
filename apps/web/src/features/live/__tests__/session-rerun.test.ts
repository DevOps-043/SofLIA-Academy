// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { administrationContext, administrationDatabase, future, qa, qaId, seedAdministration } from './session-administration.fixture';
import { readRerunOptions, rerunSession, RERUN_HYBRID } from '../services/session-rerun.service';
import { scheduleSession } from '../services/schedule.service';

// Crear el aula llama a Zoom; aquí se sustituye por una inserción directa con el id de la solicitud.
vi.mock('../services/schedule.service', () => ({ scheduleSession: vi.fn() }));

let db: PGlite;
const standardCourse = qaId(80), pastSession = qaId(81), team = qaId(82), deletedTeam = qaId(83), banned = qaId(84);
const request = qaId(90);

beforeAll(async () => { db = await administrationDatabase(); }, 60000);
afterAll(async () => db?.close());
beforeEach(async () => {
  await seedAdministration(db);
  await db.exec('reset role');
  await db.query("insert into courses(id,instructor_id,title) values($1,$2,'Curso normal QA')", [standardCourse, qa.teacher]);
  await db.query(`insert into live_sessions(id,organization_id,course_id,instructor_id,title,description,starts_at,duration_minutes,status,session_type,video_provider)
    values($1,$2,$3,$4,'Clase de repaso','Repaso guiado',now()-interval '7 days',75,'ended','webinar','zoom-video')`,
  [pastSession, qa.org, standardCourse, qa.teacher]);
  await db.query("insert into users(id,display_name,is_banned) values($1,'Cuenta bloqueada',true)", [banned]);
  await db.query("insert into organization_users values($1,$2,'member','active')", [qa.org, banned]);
  await db.query("insert into organization_nodes values($1,$2,'Equipo QA','team')", [team, qa.org]);
  // Acceso personalizado: alumno vigente, cuenta bloqueada, persona de otra empresa y un equipo eliminado.
  await db.query("insert into live_session_audiences(session_id,mode,user_ids,team_ids,revision) values($1,'selected',$2,$3,1)",
    [pastSession, [qa.learner, banned, qa.outsider], [team, deletedTeam]]);
  await db.exec('set role service_role');
  vi.mocked(scheduleSession).mockReset().mockImplementation(async (_context, body) => {
    const input = body as { request_id: string; course_id: string; title: string; description: string; starts_at: string; duration_minutes: number; session_type: string };
    await db.query(`insert into live_sessions(id,organization_id,course_id,instructor_id,title,description,starts_at,duration_minutes,session_type,video_provider)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,'zoom-video') on conflict (id) do nothing`,
    [input.request_id, qa.org, input.course_id, qa.teacher, input.title, input.description, input.starts_at, input.duration_minutes, input.session_type]);
    const { rows } = await db.query('select * from live_sessions where id=$1', [input.request_id]);
    return { session: rows[0] } as never;
  });
});

describe('opciones para programar una nueva edición', () => {
  it('ofrece al autor la configuración de la sesión y el resumen de su acceso', async () => {
    expect(await readRerunOptions(administrationContext(db, qa.teacher), 'qa-escuela', pastSession)).toEqual({
      kind: 'standard', canRerun: true,
      source: { title: 'Clase de repaso', description: 'Repaso guiado', duration_minutes: 75, session_type: 'webinar' },
      audience: { mode: 'selected', users: 3, teams: 2 },
    });
  });

  it('explica a un administrador que no es autor que no puede programarla', async () => {
    expect(await readRerunOptions(administrationContext(db, qa.admin), 'qa-escuela', pastSession)).toMatchObject({ kind: 'standard', canRerun: false });
    await expect(rerunSession(administrationContext(db, qa.admin), pastSession, { request_id: request, starts_at: future }))
      .rejects.toMatchObject({ status: 403 });
    expect(scheduleSession).not.toHaveBeenCalled();
  });

  it('oculta la sesión a quien no la imparte ni la administra', async () => {
    await expect(readRerunOptions(administrationContext(db, qa.learner), 'qa-escuela', pastSession)).rejects.toMatchObject({ status: 403 });
    await expect(readRerunOptions(administrationContext(db, qa.next), 'qa-escuela', pastSession)).rejects.toMatchObject({ status: 404 });
    await expect(readRerunOptions(administrationContext(db, qa.outsider, qa.otherOrg), 'otra-empresa', pastSession)).rejects.toMatchObject({ status: 404 });
  });

  it('dirige los talleres híbridos a su plantilla aprobada', async () => {
    const options = await readRerunOptions(administrationContext(db, qa.next), 'qa-escuela', qa.session);
    expect(options).toEqual({ kind: 'hybrid', href: `/qa-escuela/instructor/hybrid?publication=${qaId(11)}#template-${qa.template}` });
    await expect(rerunSession(administrationContext(db, qa.next), qa.session, { request_id: request, starts_at: future }))
      .rejects.toMatchObject({ status: 409, code: RERUN_HYBRID });
  });
});

describe('nueva edición', () => {
  it('reutiliza la configuración y copia solo los participantes vigentes', async () => {
    const result = await rerunSession(administrationContext(db, qa.teacher), pastSession, { request_id: request, starts_at: future });
    expect(scheduleSession).toHaveBeenCalledWith(expect.anything(), {
      request_id: request, course_id: standardCourse, title: 'Clase de repaso', description: 'Repaso guiado',
      starts_at: future, duration_minutes: 75, session_type: 'webinar',
    });
    expect(result).toMatchObject({ session: { id: request, status: 'scheduled' }, audience: 'copied', dropped: 3 });
    const { rows } = await db.query('select mode,user_ids,team_ids,revision from live_session_audiences where session_id=$1', [request]);
    expect(rows).toEqual([{ mode: 'selected', user_ids: [qa.learner], team_ids: [team], revision: 1 }]);
  });

  it('es idempotente al reintentar la misma solicitud', async () => {
    const context = administrationContext(db, qa.teacher);
    await rerunSession(context, pastSession, { request_id: request, starts_at: future, title: 'Repaso · grupo 2' });
    const retry = await rerunSession(context, pastSession, { request_id: request, starts_at: future, title: 'Repaso · grupo 2' });
    expect(retry).toMatchObject({ session: { id: request, title: 'Repaso · grupo 2' }, audience: 'copied', dropped: 0 });
    const { rows } = await db.query('select revision from live_session_audiences where session_id=$1', [request]);
    expect(rows).toEqual([{ revision: 1 }]);
  });

  it('permite no copiar el acceso y deja el del curso', async () => {
    const result = await rerunSession(administrationContext(db, qa.teacher), pastSession, { request_id: request, starts_at: future, copy_audience: false });
    expect(result).toMatchObject({ audience: 'default', dropped: 0 });
    expect((await db.query('select 1 from live_session_audiences where session_id=$1', [request])).rows).toHaveLength(0);
  });

  it('valida fecha futura y no acepta campos ajenos al contrato', async () => {
    const context = administrationContext(db, qa.teacher);
    await expect(rerunSession(context, pastSession, { request_id: request, starts_at: '2020-01-01T10:00:00Z' })).rejects.toThrow();
    await expect(rerunSession(context, pastSession, { request_id: request, starts_at: future, course_id: qa.course })).rejects.toThrow();
    expect(scheduleSession).not.toHaveBeenCalled();
  });
});
