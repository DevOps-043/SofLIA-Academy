
// @vitest-environment node

import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [org, otherOrg, applicant, admin, otherAdmin, suspended, blocked] =
  [1, 2, 3, 4, 5, 6, 7].map(id)
let db: PGlite

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table users (
      id uuid primary key, platform_role text, is_banned boolean not null default false
    );
    create table organizations (
      id uuid primary key, slug text not null unique, name text not null, is_active boolean not null
    );
    create table organization_users (
      id uuid primary key default gen_random_uuid(),
      organization_id uuid not null references organizations,
      user_id uuid not null references users,
      role text not null, status text not null, job_title text,
      joined_at timestamptz, updated_at timestamptz,
      unique (organization_id, user_id)
    );
    create table organization_join_requests (
      id uuid primary key default gen_random_uuid(),
      organization_id uuid not null references organizations,
      user_id uuid not null references users,
      status text not null, message text, job_title text,
      reviewed_by uuid references users, reviewed_at timestamptz,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now()
    );
    alter table organizations enable row level security;
    grant select on organizations to authenticated;
    grant insert, update, delete on organization_join_requests to authenticated;
    grant select, insert, update on all tables in schema public to service_role;
  `)

  const migration = readFileSync(resolve(
    process.cwd(), '../../supabase/migrations/20261202120000_transactional_organization_join_requests.sql',
  ), 'utf8')
  await db.exec(migration)
  await db.exec(migration)
  await db.query(`
    insert into organizations values ($1,'empresa-uno','Empresa Uno',true),
      ($2,'empresa-dos','Empresa Dos',true)
  `, [org, otherOrg])
  await db.query(`
    insert into users (id, platform_role) values ($1,'Usuario'), ($2,'Business'),
      ($3,'Business'), ($4,'Business'), ($5,null)
  `, [applicant, admin, otherAdmin, suspended, blocked])
  await db.query(`
    insert into organization_users (organization_id,user_id,role,status) values
      ($1,$3,'admin','active'), ($2,$4,'owner','active'), ($1,$5,'member','suspended')
  `, [org, otherOrg, admin, otherAdmin, suspended])
}, 45_000)

afterAll(async () => db?.close())

async function submit(user: string, slug: string) {
  const { rows } = await db.query<{ result: { code: string; organizationName?: string } }>(
    "select submit_organization_join_request($1,$2,'','Analista') as result", [user, slug],
  )
  return rows[0].result
}

async function review(actor: string, tenant: string, request: string, action: string) {
  const { rows } = await db.query<{ code: string }>(
    'select review_organization_join_request($1,$2,$3,$4) as code', [actor, tenant, request, action],
  )
  return rows[0].code
}

async function pendingRequest() {
  const { rows } = await db.query<{ id: string }>(
    "select id from organization_join_requests where user_id=$1 and status='pending'", [applicant],
  )
  expect(rows).toHaveLength(1)
  return rows[0].id
}

it('restringe los RPC a servicio y no abre la lectura de empresas a alumnos', async () => {
  await db.exec('set role authenticated')
  try {
    expect((await db.query('select id from organizations')).rows).toEqual([])
    await expect(db.query("insert into organization_join_requests (organization_id,user_id,status) values ($1,$2,'pending')", [org, applicant]))
      .rejects.toMatchObject({ code: '42501' })
    await expect(submit(applicant, 'empresa-uno')).rejects.toMatchObject({ code: '42501' })
    await expect(review(admin, org, id(90), 'approve')).rejects.toMatchObject({ code: '42501' })
  } finally {
    await db.exec('reset role')
  }
})

it('resuelve el slug literal y evita solicitudes pendientes duplicadas antes y después de un rechazo', async () => {
  await db.exec('set role service_role')
  try {
    expect(await submit(applicant, 'empresa-%')).toEqual({ code: 'ORG_NOT_FOUND' })
    expect(await submit(blocked, 'empresa-uno')).toEqual({ code: 'INVALID_FLOW' })
    expect(await submit(suspended, 'empresa-uno')).toEqual({ code: 'MEMBERSHIP_SUSPENDED' })
    expect(await submit(applicant, ' Empresa-Uno ')).toEqual({ code: 'OK', organizationName: 'Empresa Uno' })
    const first = await pendingRequest()
    expect(await submit(applicant, 'empresa-uno')).toEqual({ code: 'JOIN_REQUEST_PENDING' })
    expect(await submit(applicant, 'empresa-dos')).toEqual({ code: 'JOIN_REQUEST_OTHER_PENDING' })
    expect(await review(otherAdmin, org, first, 'approve')).toBe('FORBIDDEN')
    expect(await review(otherAdmin, otherOrg, first, 'approve')).toBe('JOIN_REQUEST_NOT_FOUND')
    expect(await review(admin, org, first, 'reject')).toBe('OK')
    expect(await submit(applicant, 'empresa-uno')).toMatchObject({ code: 'OK' })
    const second = await pendingRequest()
    expect(second).not.toBe(first)
    expect(await review(admin, org, second, 'reject')).toBe('OK')
  } finally {
    await db.exec('reset role')
  }
})

it('revierte una aprobación fallida, permite reintentar y conserva el historial al reingresar', async () => {
  expect(await submit(applicant, 'empresa-uno')).toMatchObject({ code: 'OK' })
  const request = await pendingRequest()
  await db.exec(`
    create function fail_review() returns trigger language plpgsql as $$
    begin
      raise exception 'Fallo simulado al confirmar la revisión';
    end; $$;
    create trigger fail_review before update on organization_join_requests
      for each row execute function fail_review();
  `)
  try {
    await expect(review(admin, org, request, 'approve')).rejects.toThrow('Fallo simulado')
  } finally {
    await db.exec('drop trigger fail_review on organization_join_requests')
  }

  expect(await pendingRequest()).toBe(request)
  expect((await db.query('select id from organization_users where user_id=$1', [applicant])).rows).toEqual([])
  expect((await db.query('select platform_role from users where id=$1', [applicant])).rows)
    .toEqual([{ platform_role: 'Usuario' }])

  expect(await review(admin, org, request, 'approve')).toBe('OK')
  expect(await review(admin, org, request, 'approve')).toBe('OK')
  expect(await review(admin, org, request, 'reject')).toBe('JOIN_REQUEST_ALREADY_PROCESSED')

  await db.query("update organization_users set status='removed' where user_id=$1", [applicant])
  expect(await submit(applicant, 'empresa-uno')).toMatchObject({ code: 'OK' })
  expect(await review(admin, org, await pendingRequest(), 'approve')).toBe('OK')
  expect((await db.query('select role, status from organization_users where user_id=$1', [applicant])).rows)
    .toEqual([{ role: 'member', status: 'active' }])
  expect((await db.query("select id from organization_join_requests where user_id=$1 and status='approved'", [applicant])).rows)
    .toHaveLength(2)
})
