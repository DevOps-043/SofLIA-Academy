// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createWorkspaceDatabase } from './workspace-database.fixture';
import { emptyStudioState } from '../live-studio-domain';
import type { StudioState } from '../live-studio.contract';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const org = id(1), teacher = id(11), student = id(13), stranger = id(14), classmate = id(15), course = id(21), session = id(31);
let db: PGlite;

beforeAll(async () => {
  db = await createWorkspaceDatabase(false);
  for (const migration of ['20261012193000_live_studio_runtime.sql', '20261103120000_live_studio_participation.sql', '20261119190000_live_studio_tutor.sql',
    '20261214100000_live_session_ratings.sql', '20261214100100_live_session_metrics.sql']) {
    const sql = readFileSync(resolve(process.cwd(), '../../supabase/migrations', migration), 'utf8');
    // Reejecutable: aplicar dos veces no debe fallar ni duplicar triggers.
    await db.exec(sql); await db.exec(sql);
  }
  await db.exec(`insert into organizations(id) values('${org}');
    insert into users(id,display_name) values('${teacher}','Instructor'),('${student}','Alumno'),('${stranger}','Ajeno'),('${classmate}','Compañera');
    insert into organization_users values('${org}','${teacher}','member','active'),('${org}','${student}','member','active'),('${org}','${stranger}','member','active'),('${org}','${classmate}','member','active');
    insert into organization_instructors(organization_id,user_id) values('${org}','${teacher}');
    insert into courses values('${course}','${teacher}','Curso');
    insert into organization_course_assignments(organization_id,course_id,user_id) values('${org}','${course}','${student}'),('${org}','${course}','${classmate}');
    insert into live_sessions(id,organization_id,course_id,instructor_id,title,starts_at,duration_minutes,status) values('${session}','${org}','${course}','${teacher}','Sesión',now(),60,'live');
    grant select on organizations,users,organization_users,courses,organization_course_assignments to service_role;`);
}, 60000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec('reset role');
  await db.query("update live_sessions set status='live', starts_at=now() where id=$1", [session]);
  for (const table of ['live_session_ratings', 'live_studio_chat_log', 'live_attendance', 'live_session_presence_peaks', 'live_studio_private_tutor_turns',
    'live_session_metric_insights', 'live_studio_commands', 'live_studio_revisions', 'live_studio_state']) await db.query(`delete from ${table}`);
  await db.query('insert into live_studio_state(session_id,revision,state) values($1,0,$2)', [session, emptyStudioState()]);
  await db.exec('set role service_role');
});

const rate = (user: string, rating: number, comment: string | null = null) =>
  db.query<{ result: { rating: number; comment: string | null; updated_at: string } }>('select public.live_rate_session($1,$2,$3,$4,$5) as result', [org, user, session, rating, comment]);
const message = (user: string, content: string, messageId: string = randomUUID()) => ({ id: messageId, user_id: user, author: 'Alumno', instructor: false, content, question: content.includes('?'), room_id: null, created_at: '2026-01-01T00:00:00.000Z' });
async function stored() { return (await db.query<{ state: StudioState; revision: number }>('select state,revision from live_studio_state where session_id=$1', [session])).rows[0]; }
/** El aula usa el id del comando como id del mensaje; así lo sella el commit. */
async function commit(type: string, mutate: (state: StudioState, commandId: string) => StudioState, user = student) {
  const current = await stored();
  const commandId = randomUUID();
  const next = mutate({ ...current.state, revision: current.revision + 1 }, commandId);
  return db.query('select public.live_studio_commit($1,$2,$3,$4,$5,$6,$7,$8) as revision', [org, user, session, commandId, 'a'.repeat(64), current.revision, type, next]);
}
const logged = async () => (await db.query<{ content: string; created_at: string }>('select content,created_at from live_studio_chat_log where session_id=$1 order by created_at,content', [session])).rows;

describe('calificación de la sesión', () => {
  it('permite calificar a un participante, actualiza sin duplicar y conserva u omite el comentario', async () => {
    const first = (await rate(student, 4, '  Muy útil  ')).rows[0].result;
    expect(first).toMatchObject({ rating: 4, comment: 'Muy útil' });
    expect((await rate(student, 5)).rows[0].result).toMatchObject({ rating: 5, comment: 'Muy útil' });
    expect((await rate(student, 3, '')).rows[0].result).toMatchObject({ rating: 3, comment: null });
    expect((await db.query('select count(*)::int as total from live_session_ratings')).rows[0]).toEqual({ total: 1 });
  });
  it('rechaza al instructor, a quien no tiene acceso, valores inválidos y sesiones canceladas', async () => {
    await expect(rate(teacher, 5)).rejects.toThrow('RATING_INSTRUCTOR');
    await expect(rate(stranger, 5)).rejects.toThrow('LIVE_FORBIDDEN');
    await expect(rate(student, 6)).rejects.toThrow('RATING_INVALID');
    await expect(rate(student, 4, 'x'.repeat(1001))).rejects.toThrow('RATING_INVALID');
    await db.exec('reset role'); await db.query("update live_sessions set status='cancelled' where id=$1", [session]); await db.exec('set role service_role');
    await expect(rate(student, 4)).rejects.toThrow('RATING_CLOSED');
  });
  it('admite calificar una sesión finalizada y rechaza a un participante bloqueado', async () => {
    await db.exec('reset role'); await db.query("update live_sessions set status='ended' where id=$1", [session]);
    await db.query(`update live_studio_state set state=jsonb_set(state,'{moderation,restrictions}',jsonb_build_object($1::text,'blocked')) where session_id=$2`, [classmate, session]);
    await db.exec('set role service_role');
    expect((await rate(student, 2)).rows[0].result.rating).toBe(2);
    await expect(rate(classmate, 5)).rejects.toThrow('LIVE_FORBIDDEN');
  });
  it('no expone calificaciones, chat ni consultas privadas a clientes autenticados', async () => {
    await rate(student, 4, 'Comentario');
    await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub='${student}'`);
    for (const table of ['live_session_ratings', 'live_studio_chat_log', 'live_studio_private_tutor_turns', 'live_session_metric_insights', 'live_session_presence_peaks'])
      await expect(db.query(`select * from ${table}`)).rejects.toThrow('permission denied');
    await expect(db.query('select public.live_rate_session($1,$2,$3,5,null)', [org, student, session])).rejects.toThrow('permission denied');
  });
});

describe('historial completo del chat', () => {
  it('copia cada mensaje nuevo con la hora confirmada y no duplica con latidos de presencia', async () => {
    await commit('post', (state, command) => ({ ...state, messages: [message(student, '¿Cómo se calcula?', command)] }));
    await commit('presence', state => ({ ...state, members: [{ user_id: student, name: 'Alumno', instructor: false, room_id: null, seen_at: new Date().toISOString() }] }));
    const rows = await logged();
    expect(rows).toHaveLength(1);
    expect(rows[0].content).toBe('¿Cómo se calcula?');
    expect(new Date(rows[0].created_at).toISOString()).not.toBe('2026-01-01T00:00:00.000Z');
  });
  it('conserva los mensajes que el aula descarta al deslizar su ventana', async () => {
    await commit('post', (state, command) => ({ ...state, messages: [message(student, 'Primero', command)] }));
    // El estado retiene un máximo de mensajes; el anterior desaparece del JSON.
    await commit('post', (state, command) => ({ ...state, messages: [message(classmate, 'Segundo', command)] }), classmate);
    expect((await stored()).state.messages.map(item => item.content)).toEqual(['Segundo']);
    expect((await logged()).map(row => row.content).sort()).toEqual(['Primero', 'Segundo']);
  });
  it('nunca bloquea el commit del chat si la copia falla', async () => {
    await db.exec('reset role; revoke insert on live_studio_chat_log from service_role; set role service_role');
    try {
      await commit('post', (state, command) => ({ ...state, messages: [message(student, 'Sigue funcionando', command)] }));
      expect((await stored()).state.messages[0].content).toBe('Sigue funcionando');
    } finally { await db.exec('reset role; grant insert on live_studio_chat_log to service_role; set role service_role'); }
    expect(await logged()).toHaveLength(0);
  });
});

describe('asistencia y permanencia', () => {
  const mark = (user: string, connected: number) => db.query('select public.live_studio_mark_attendance($1,$2,$3,$4)', [org, user, session, connected]);
  it('acumula segundos entre latidos cercanos, ignora huecos largos y conserva el pico', async () => {
    await mark(student, 3);
    await db.exec('reset role');
    await db.query("update live_attendance set last_seen_at=now()-interval '30 seconds' where user_id=$1", [student]);
    await db.exec('set role service_role');
    await mark(student, 2);
    let row = (await db.query<{ present_seconds: number }>('select present_seconds from live_attendance where user_id=$1', [student])).rows[0];
    expect(row.present_seconds).toBeGreaterThanOrEqual(29);
    expect(row.present_seconds).toBeLessThanOrEqual(31);
    await db.exec('reset role');
    await db.query("update live_attendance set last_seen_at=now()-interval '10 minutes' where user_id=$1", [student]);
    await db.exec('set role service_role');
    await mark(student, 1);
    row = (await db.query<{ present_seconds: number }>('select present_seconds from live_attendance where user_id=$1', [student])).rows[0];
    expect(row.present_seconds).toBeLessThanOrEqual(31);
    expect((await db.query('select peak_connected from live_session_presence_peaks where session_id=$1', [session])).rows[0]).toEqual({ peak_connected: 3 });
  });
  it('no bloquea la eliminación de la cuenta: su asistencia se borra con ella', async () => {
    const leaving = id(16);
    await db.exec('reset role');
    await db.query("insert into users(id,display_name) values($1,'Temporal')", [leaving]);
    await db.query("insert into organization_users values($1,$2,'member','active')", [org, leaving]);
    await db.query('insert into organization_course_assignments(organization_id,course_id,user_id) values($1,$2,$3)', [org, course, leaving]);
    await db.exec('set role service_role');
    await mark(leaving, 1);
    await rate(leaving, 4, 'Bien');
    await db.exec('reset role');
    await db.query('delete from organization_course_assignments where user_id=$1', [leaving]);
    await db.query('delete from organization_users where user_id=$1', [leaving]);
    await db.query('delete from users where id=$1', [leaving]);
    expect((await db.query('select * from live_attendance where user_id=$1', [leaving])).rows).toHaveLength(0);
    expect((await db.query('select * from live_session_ratings where user_id=$1', [leaving])).rows).toHaveLength(0);
    await db.exec('set role service_role');
  });
  it('no registra asistencia en sesiones finalizadas ni acepta conteos inválidos', async () => {
    await expect(mark(student, 501)).rejects.toThrow('ATTENDANCE_INVALID');
    await db.exec('reset role'); await db.query("update live_sessions set status='ended' where id=$1", [session]); await db.exec('set role service_role');
    await mark(student, 1);
    expect((await db.query('select * from live_attendance')).rows).toHaveLength(0);
  });
});

describe('retención', () => {
  it('purga chat, consultas privadas y recomendaciones vencidas y conserva la nota sin comentario', async () => {
    await rate(student, 4, 'Comentario');
    await commit('post', state => ({ ...state, messages: [message(student, 'Hola')] }));
    await db.exec('reset role');
    await db.query("insert into live_studio_private_tutor_turns(session_id,user_id,question,answer_chars) values($1,$2,'¿Duda?',10)", [session, student]);
    await db.query("insert into live_session_metric_insights(session_id,insights) values($1,'{}')", [session]);
    await db.exec('set role service_role');
    await db.query('select public.live_session_metrics_purge()');
    expect((await logged())).toHaveLength(1);
    await db.exec('reset role');
    await db.query("update live_sessions set status='ended', starts_at=now()-interval '40 days' where id=$1", [session]);
    await db.exec('set role service_role');
    await db.query('select public.live_session_metrics_purge()');
    expect(await logged()).toHaveLength(0);
    expect((await db.query('select * from live_studio_private_tutor_turns')).rows).toHaveLength(0);
    expect((await db.query('select * from live_session_metric_insights')).rows).toHaveLength(0);
    expect((await db.query('select rating,comment from live_session_ratings')).rows).toEqual([{ rating: 4, comment: null }]);
  });
});
