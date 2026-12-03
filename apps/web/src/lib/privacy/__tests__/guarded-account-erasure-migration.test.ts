
// @vitest-environment node

import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'

let db: PGlite
const userId = '30000000-0000-4000-8000-000000000001'

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema private;
    grant usage on schema private to service_role;
    create table auth.users (id uuid primary key);
    create table public.users (id uuid primary key references auth.users on delete cascade);
    create table courses (instructor_id uuid references users);
    create table live_sessions (instructor_id uuid references users);
    create table course_lessons (instructor_id uuid references users);
    create table live_recording_audit (actor_id uuid references users);
    create table user_attempt_unlocks (granted_by uuid not null references users, reason text);
    create table live_scheduling_requests (user_id uuid not null references users, state text);
    create table live_recording_preferences (actor_id uuid references users);
    create table live_messages (user_id uuid references users, author_name text, content text);
    create table privacy_deletion_requests (user_id uuid references users on delete set null, subject_user_id uuid);
    create table retained_history (user_id uuid references users on delete cascade);
    create table unmanaged_auth_data (user_id uuid references auth.users on delete cascade);
    create table live_studio_state (session_id uuid primary key, state jsonb not null);
    create table live_private_messages (user_id uuid references users);
    create table notification_email_queue (user_id uuid references users);
    create table notification_push_subscriptions (user_id uuid references users);
    create table user_notification_preferences (user_id uuid references users);
    create table user_notifications (user_id uuid references users);
    create table password_reset_tokens (user_id uuid references users);
    create table refresh_tokens (user_id uuid references users);
    create table user_session (user_id uuid references users);
    create table oauth_accounts (user_id uuid references users);
    create table organization_instructors (user_id uuid references users);
    create table organization_users (user_id uuid references users);
  `)
  const migration = readFileSync(resolve(
    process.cwd(), '../../supabase/migrations/20261202122000_guarded_account_erasure.sql',
  ), 'utf8')
  await db.exec(migration)
  await db.exec(migration)
  const studioGuard = readFileSync(resolve(
    process.cwd(), '../../supabase/migrations/20261202221000_guard_account_erasure_studio_state.sql',
  ), 'utf8')
  await db.exec(studioGuard)
  await db.exec(studioGuard)
  await db.query('insert into auth.users values ($1)', [userId])
  await db.query('insert into public.users values ($1)', [userId])
  await db.query('insert into privacy_deletion_requests values ($1,$1)', [userId])
}, 45_000)

afterAll(async () => db?.close())

async function erase() {
  const { rows } = await db.query<{ result: { user_deleted: boolean } }>(
    'select erase_academy_user_data($1) as result', [userId],
  )
  return rows[0].result
}

it('impide el acceso directo de sesiones de usuario al RPC', async () => {
  await db.exec('set role authenticated')
  try {
    await expect(erase()).rejects.toMatchObject({ code: '42501' })
  } finally {
    await db.exec('reset role')
  }
})

it('detiene la baja hasta reasignar al instructor y clasificar los datos vinculados', async () => {
  await db.query('insert into live_sessions values ($1)', [userId])
  try {
    await expect(erase()).rejects.toThrow('INSTRUCTOR_REASSIGNMENT_REQUIRED')
  } finally {
    await db.exec('delete from live_sessions')
  }

  await db.query('insert into retained_history values ($1)', [userId])
  try {
    await expect(erase()).rejects.toMatchObject({
      code: '23503', constraint: 'retained_history_user_id_fkey',
    })
    expect((await db.query('select user_id from retained_history')).rows).toEqual([{ user_id: userId }])
  } finally {
    await db.exec('delete from retained_history')
  }

  await db.query('insert into unmanaged_auth_data values ($1)', [userId])
  try {
    await expect(erase()).rejects.toMatchObject({
      code: '23503', constraint: 'unmanaged_auth_data_user_id_fkey',
    })
  } finally {
    await db.exec('delete from unmanaged_auth_data')
  }
})

it('protege datos estructurados de Studio que carecen de clave foránea', async () => {
  const states = [
    { messages: [{ user_id: userId, content: 'Aporte del titular' }] },
    { rooms: [{ user_ids: [userId] }] },
    { moderation: { restrictions: { [userId]: 'blocked' } } },
    { participation: { [userId]: {} } },
    { answers: [{ user_id: userId, answer: 1 }] },
  ]
  await db.query('insert into live_private_messages values ($1)', [userId])
  try {
    for (const state of states) {
      await db.query('insert into live_studio_state values (gen_random_uuid(), $1)', [JSON.stringify(state)])
      await expect(erase()).rejects.toMatchObject({ code: '23503', detail: 'live_studio_state.state' })
      await expect(db.query('delete from auth.users where id=$1', [userId]))
        .rejects.toMatchObject({ code: '23503', detail: 'live_studio_state.state' })
      expect((await db.query('select user_id from live_private_messages')).rows).toEqual([{ user_id: userId }])
      expect((await db.query('select state from live_studio_state')).rows).toEqual([{ state }])
      await db.exec('delete from live_studio_state')
    }
  } finally {
    await db.exec('delete from live_studio_state')
    await db.exec('delete from live_private_messages')
  }
})

it('protege un turno publicado del tutor aunque su clave foránea tenga cascada', async () => {
  const tutorMigration = readFileSync(resolve(
    process.cwd(), '../../supabase/migrations/20261119190000_live_studio_tutor.sql',
  ), 'utf8')
  await db.exec(tutorMigration)
  const { rows: [session] } = await db.query<{ session_id: string }>(
    "insert into live_studio_state values (gen_random_uuid(), '{}') returning session_id",
  )
  await db.query(
    "insert into live_studio_tutor_turns (session_id,user_id,post_id,attempt_id,answer) values ($1,$2,gen_random_uuid(),gen_random_uuid(),'Respuesta compartida')",
    [session.session_id, userId],
  )
  try {
    await expect(erase()).rejects.toMatchObject({
      code: '23503', constraint: 'live_studio_tutor_turns_user_id_fkey',
    })
    expect((await db.query('select answer from live_studio_tutor_turns')).rows)
      .toEqual([{ answer: 'Respuesta compartida' }])
  } finally {
    await db.exec('delete from live_studio_state')
  }
})

it('retiene hechos de auditoría, retira datos privados y permite reintentar antes de completar Auth', async () => {
  const unrelatedState = { messages: [{ user_id: '30000000-0000-4000-8000-000000000002' }] }
  await db.query('insert into live_studio_state values (gen_random_uuid(), $1)', [JSON.stringify(unrelatedState)])
  await db.query('insert into live_recording_audit values ($1)', [userId])
  await db.query('insert into live_private_messages values ($1)', [userId])
  await db.query("insert into user_attempt_unlocks values ($1,'privado')", [userId])
  await db.query("insert into live_scheduling_requests values ($1,'completed')", [userId])
  await db.exec('set role service_role')
  try {
    expect(await erase()).toEqual({ user_deleted: true })
    expect(await erase()).toEqual({ user_deleted: false })
  } finally {
    await db.exec('reset role')
  }

  expect((await db.query('select actor_id from live_recording_audit')).rows).toEqual([{ actor_id: null }])
  expect((await db.query('select granted_by, reason from user_attempt_unlocks')).rows)
    .toEqual([{ granted_by: null, reason: null }])
  expect((await db.query('select user_id, state from live_scheduling_requests')).rows)
    .toEqual([{ user_id: null, state: 'completed' }])
  expect((await db.query('select * from live_private_messages')).rows).toEqual([])
  expect((await db.query('select id from auth.users')).rows).toEqual([{ id: userId }])
  expect((await db.query('select user_id, subject_user_id from privacy_deletion_requests')).rows)
    .toEqual([{ user_id: null, subject_user_id: userId }])
})
