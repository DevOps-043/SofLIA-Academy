
// @vitest-environment node

import { PGlite } from '@electric-sql/pglite'
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { requireOrgAccess } from '@/lib/auth/business-auth/organization.service'
import type { Database } from '@/lib/supabase/types'

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [org, otherOrg, member, owner, orgAdmin, platformAdmin, otherOwner] =
  [1, 2, 3, 4, 5, 6, 7].map(id)
let db: PGlite

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table users (id uuid primary key, email text, platform_role text, is_banned boolean);
    create table organizations (
      id uuid primary key, slug text not null unique, name text not null, is_active boolean not null
    );
    create table organization_users (
      id uuid primary key default gen_random_uuid(),
      organization_id uuid references organizations,
      user_id uuid references users, role text, status text, region_id uuid,
      zone_id uuid, team_id uuid, hierarchy_scope text, updated_at timestamptz, job_title text, joined_at timestamptz,
      unique (organization_id, user_id)
    );
    create table organization_regions (organization_id uuid, manager_id uuid);
    create table organization_zones (organization_id uuid, manager_id uuid);
    create table organization_nodes (id uuid primary key, organization_id uuid, manager_id uuid);
    create table organization_node_users (node_id uuid references organization_nodes, user_id uuid);
    create table organization_teams (organization_id uuid, leader_id uuid);
    create table work_teams (team_id uuid primary key, organization_id uuid, team_leader_id uuid);
    create table work_team_members (team_id uuid references work_teams, user_id uuid);
    create table organization_instructors (organization_id uuid, user_id uuid);
    create table organization_course_assignments (
      organization_id uuid, user_id uuid, status text, completed_at timestamptz, updated_at timestamptz
    );
    create table user_learning_path_assignments (
      organization_id uuid, user_id uuid, status text, updated_at timestamptz
    );
    create table organization_join_requests (
      organization_id uuid, user_id uuid, status text, reviewed_by uuid, reviewed_at timestamptz,
      updated_at timestamptz, id uuid primary key default gen_random_uuid(),
      message text, job_title text, created_at timestamptz default now()
    );
    create table user_invitations (organization_id uuid, email text, status text);
    create table security_audit_log (
      actor_id uuid, actor_role text, action text, resource_type text,
      resource_id text, org_id uuid, result text
    );
    grant select, insert, update, delete on all tables in schema public to service_role;
  `)
  const migration = readFileSync(resolve(
    process.cwd(), '../../supabase/migrations/20261202121000_remove_organization_membership.sql',
  ), 'utf8')
  await db.exec(migration)
  await db.exec(migration)
  const joinMigration = readFileSync(resolve(
    process.cwd(), '../../supabase/migrations/20261202120000_transactional_organization_join_requests.sql',
  ), 'utf8')
  await db.exec(joinMigration)
  await db.query(
    "insert into organizations values ($1,'empresa-uno','Empresa Uno',true),($2,'empresa-dos','Empresa Dos',true)",
    [org, otherOrg],
  )
  await db.query(`
    insert into users values ($1,'miembro@example.test','Business',false),
      ($2,null,'Business',false), ($3,null,'Business',false),
      ($4,null,'Administrador',false), ($5,null,'Business',false)
  `, [member, owner, orgAdmin, platformAdmin, otherOwner])
  await db.query(`
    insert into organization_users (organization_id,user_id,role,status) values
      ($1,$3,'member','active'), ($2,$3,'member','active'), ($1,$4,'owner','active'),
      ($1,$5,'admin','active'), ($2,$6,'owner','active')
  `, [org, otherOrg, member, owner, orgAdmin, otherOwner])
}, 45_000)

afterAll(async () => db?.close())

async function remove(actor: string, tenant: string, target: string) {
  const { rows } = await db.query<{ code: string }>(
    'select remove_organization_membership($1,$2,$3) as code', [actor, tenant, target],
  )
  return rows[0].code
}

it('reserva el RPC a servicio y protege los cargos y el último propietario activo', async () => {
  await db.exec('set role authenticated')
  try {
    await expect(remove(orgAdmin, org, member)).rejects.toMatchObject({ code: '42501' })
  } finally {
    await db.exec('reset role')
  }

  expect(await remove(member, org, orgAdmin)).toBe('FORBIDDEN')
  expect(await remove(otherOwner, org, member)).toBe('FORBIDDEN')
  expect(await remove(orgAdmin, org, owner)).toBe('FORBIDDEN')
  expect(await remove(platformAdmin, org, owner)).toBe('LAST_ACTIVE_OWNER')
  await db.query("insert into organization_users (organization_id,user_id,role,status) values ($1,$2,'owner','active')", [org, otherOwner])
  try {
    expect(await remove(owner, org, otherOwner)).toBe('FORBIDDEN')
    expect(await remove(owner, org, orgAdmin)).toBe('OK')
    await db.query("update organization_users set status='active' where organization_id=$1 and user_id=$2", [org, orgAdmin])
  } finally {
    await db.query("delete from organization_users where organization_id=$1 and user_id=$2", [org, otherOwner])
    await db.exec('delete from security_audit_log')
  }
  await expect(db.query("update organization_users set status='suspended' where user_id=$1", [owner]))
    .rejects.toThrow('LAST_ACTIVE_OWNER')
})

it('retira accesos de una empresa, conserva el resto y registra una sola salida al reintentar', async () => {
  const nodes = [id(11), id(12)]
  await db.query('insert into organization_nodes values ($1,$3,$5),($2,$4,$5)', [...nodes, org, otherOrg, member])
  await db.query('insert into organization_node_users values ($1,$3),($2,$3)', [...nodes, member])
  await db.query(`
    insert into organization_course_assignments (organization_id,user_id,status,completed_at)
    values ($1,$3,'completed',now()),($2,$3,'assigned',null)
  `, [org, otherOrg, member])
  await db.query("insert into user_learning_path_assignments values ($1,$3,'assigned',null),($2,$3,'assigned',null)", [org, otherOrg, member])
  await db.query("insert into user_invitations values ($1,'miembro@example.test','pending'),($2,'miembro@example.test','pending')", [org, otherOrg])

  await db.exec('set role service_role')
  try {
    expect(await remove(orgAdmin, org, member)).toBe('OK')
    expect(await remove(orgAdmin, org, member)).toBe('OK')
  } finally {
    await db.exec('reset role')
  }

  expect((await db.query('select id from users where id=$1', [member])).rows).toEqual([{ id: member }])
  expect((await db.query('select organization_id, status from organization_users where user_id=$1 order by organization_id', [member])).rows)
    .toEqual([{ organization_id: org, status: 'removed' }, { organization_id: otherOrg, status: 'active' }])
  expect((await db.query('select node_id from organization_node_users where user_id=$1', [member])).rows)
    .toEqual([{ node_id: nodes[1] }])
  expect((await db.query('select status, completed_at is not null as completed from organization_course_assignments order by organization_id')).rows)
    .toEqual([{ status: 'completed', completed: true }, { status: 'assigned', completed: false }])
  expect((await db.query('select status from user_learning_path_assignments order by organization_id')).rows)
    .toEqual([{ status: 'revoked' }, { status: 'assigned' }])
  expect((await db.query('select status from user_invitations order by organization_id')).rows)
    .toEqual([{ status: 'revoked' }, { status: 'pending' }])
  expect((await db.query('select org_id from security_audit_log')).rows).toEqual([{ org_id: org }])
})

it('revalida la misma identidad tras ingreso, expulsión y reingreso sin afectar la segunda empresa', async () => {
  const learner = id(30)
  await db.query("insert into users values ($1,null,'Usuario',false)", [learner])

  // PostgREST simulado sobre el mismo PostgreSQL que ejecuta las transiciones.
  // requireOrgAccess conserva su consulta y su filtro de membresía reales.
  const supabase = createClient<Database>('https://academy.example.test', 'test-only', {
    global: {
      fetch: async (input) => {
        const url = new URL(String(input))
        const filter = (name: string) => url.searchParams.get(name)?.slice(3)
        const result = url.pathname.endsWith('/organizations')
          ? await db.query(
              'select id, slug from organizations where slug=$1 and is_active=$2',
              [filter('slug'), filter('is_active')],
            )
          : await db.query(
              'select role from organization_users where organization_id=$1 and user_id=$2 and status=$3',
              [filter('organization_id'), filter('user_id'), filter('status')],
            )

        return result.rows.length === 1
          ? Response.json(result.rows[0])
          : Response.json({ code: 'PGRST116' }, { status: 406 })
      },
    },
  })
  const logger = { auth: vi.fn(), warn: vi.fn() }
  const access = (organizationSlug: string) => requireOrgAccess({
    supabase, userId: learner, organizationSlug, logger,
    isPlatformAdmin: false, adminFallbackRole: 'member',
  })
  const submit = () => db.query<{ result: { code: string } }>(
    "select submit_organization_join_request($1,' Empresa-Uno ','','Analista') as result", [learner],
  )
  const approve = async () => {
    const { rows: pending } = await db.query<{ id: string }>(
      "select id from organization_join_requests where user_id=$1 and status='pending'", [learner],
    )
    expect(pending).toHaveLength(1)
    const { rows } = await db.query(
      "select review_organization_join_request($1,$2,$3,'approve') as code",
      [orgAdmin, org, pending[0].id],
    )
    expect(rows).toEqual([{ code: 'OK' }])
  }

  expect(await access('empresa-uno')).toMatchObject({ ok: false, error: { status: 403 } })
  expect((await submit()).rows).toMatchObject([{ result: { code: 'OK' } }])
  expect(await access('empresa-uno')).toMatchObject({ ok: false, error: { status: 403 } })
  await approve()
  expect(await access('empresa-uno')).toMatchObject({ ok: true, value: { organizationId: org } })

  await db.query(
    "insert into organization_users (organization_id,user_id,role,status) values ($1,$2,'member','active')",
    [otherOrg, learner],
  )
  expect(await access('empresa-dos')).toMatchObject({ ok: true, value: { organizationId: otherOrg } })
  expect(await remove(orgAdmin, org, learner)).toBe('OK')
  expect(await access('empresa-uno')).toMatchObject({ ok: false, error: { status: 403 } })
  expect(await access('empresa-dos')).toMatchObject({ ok: true, value: { organizationId: otherOrg } })

  expect((await submit()).rows).toMatchObject([{ result: { code: 'OK' } }])
  await approve()
  expect(await access('empresa-uno')).toMatchObject({ ok: true, value: { organizationId: org } })
  const { rows } = await db.query(
    "select status from organization_users where organization_id=$1 and user_id=$2", [org, learner],
  )
  expect(rows).toEqual([{ status: 'active' }])
})
