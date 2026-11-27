// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createWorkspaceDatabase } from './workspace-database.fixture';

const id = (n: number) => `34000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const org = id(1);
const otherOrg = id(2);
const instructor = id(3);
const learner = id(4);
const course = id(5);
const legacy = id(6);
const external = id(7);
const artifact = id(8);
let db: PGlite;

beforeAll(async () => {
  db = await createWorkspaceDatabase(true);
  await db.exec(`
    alter table users add column platform_role text;
    alter table courses add column approval_status text default 'approved';
    alter table courses add column slug text unique;
    create table user_course_enrollments(course_id uuid, organization_id uuid, user_id uuid);
    create table organization_course_purchases(course_id uuid, organization_id uuid);
    create table hierarchy_course_assignments(course_id uuid, organization_id uuid);
    grant select on courses, organization_users, organization_instructors, users,
      organization_course_assignments, live_sessions, live_attendance, live_activity_responses, live_activities
      to service_role;
    grant insert on organization_course_assignments, user_course_enrollments, organization_course_purchases,
      hierarchy_course_assignments, live_sessions to service_role;
    grant insert, update on courses to service_role;
  `);
  for (const migration of [
    '20261111110000_live_catalog_session_periods.sql',
    '20261126120000_hybrid_publication_storage.sql',
    '20261127120000_hybrid_course_tenant_scope.sql',
    '20261127120000_hybrid_course_tenant_scope.sql',
  ]) {
    await db.exec(readFileSync(resolve(process.cwd(), '../../supabase/migrations', migration), 'utf8'));
  }
  await db.query('insert into organizations(id) values ($1), ($2)', [org, otherOrg]);
  await db.query('insert into users(id) values ($1), ($2)', [instructor, learner]);
  await db.query(`
    insert into organization_users values
      ($1,$3,'admin','active'), ($2,$3,'admin','active'),
      ($1,$4,'member','active'), ($2,$4,'member','active')
  `, [org, otherOrg, instructor, learner]);
  await db.query("insert into courses(id,instructor_id,title,hybrid_organization_id,slug) values ($1,$3,'Híbrido',$4,'hibrido'),($2,$3,'Legacy',null,'legacy')",
    [course, legacy, instructor, org]);
  await db.query('insert into hybrid_publication_organizations values($1,$2)', [external, org]);
  await db.query('insert into hybrid_publication_artifacts values($1,$2,$3,$4)', [external, artifact, org, course]);
}, 60_000);

afterAll(async () => { await db?.close(); });

it('Hub filtra por el tenant del curso antes de contar o paginar', async () => {
  for (const [organizationId, expectedCourses] of [[org, [course, legacy]], [otherOrg, [legacy]]] as const) {
    const { rows } = await db.query<{ catalog: { courses: { id: string }[]; courseTotal: number } }>(
      'select public.live_catalog($1,$2,true) as catalog', [organizationId, instructor]);
    expect(rows[0].catalog.courses.map(row => row.id).sort()).toEqual([...expectedCourses].sort());
    expect(rows[0].catalog.courseTotal).toBe(expectedCourses.length);
  }
});

it('un escritor privilegiado no puede asignar, inscribir ni adquirir en otro tenant', async () => {
  await db.exec('set role service_role');
  try {
    for (const table of ['organization_course_assignments', 'user_course_enrollments']) {
      await expect(db.query(`insert into ${table}(course_id,organization_id,user_id) values($1,$2,$3)`,
        [course, otherOrg, learner])).rejects.toThrow('HYBRID_COURSE_SCOPE_FORBIDDEN');
    }
    for (const table of ['organization_course_purchases', 'hierarchy_course_assignments']) {
      await expect(db.query(`insert into ${table}(course_id,organization_id) values($1,$2)`,
        [course, otherOrg])).rejects.toThrow('HYBRID_COURSE_SCOPE_FORBIDDEN');
    }
    await expect(db.query('insert into user_course_enrollments values($1,null,$2)', [course, learner]))
      .rejects.toThrow('HYBRID_COURSE_SCOPE_FORBIDDEN');
    await db.query('insert into user_course_enrollments values($1,$2,$3),($4,null,$3)', [course, org, learner, legacy]);
  } finally {
    await db.exec('reset role');
  }
});

it('RLS requiere membresía vigente para el híbrido y conserva la inscripción legacy', async () => {
  await db.query('insert into user_course_enrollments values($1,$2,$3),($4,null,$3)', [course, org, instructor, legacy]);
  await db.query("update organization_users set status='suspended' where organization_id=$1 and user_id=$2", [org, instructor]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [instructor]);
  await db.exec('set role authenticated');
  try {
    const { rows } = await db.query('select user_can_access_course($1) as hybrid, user_can_access_course($2) as legacy', [course, legacy]);
    expect(rows).toEqual([{ hybrid: false, legacy: true }]);
  } finally {
    await db.exec('reset role');
    await db.query("update organization_users set status='active' where organization_id=$1 and user_id=$2", [org, instructor]);
  }
});

it('el vínculo externo no puede adoptar un curso global ni alterar su ámbito después', async () => {
  await expect(db.query('update hybrid_publication_artifacts set course_id=$1 where artifact_id=$2', [legacy, artifact]))
    .rejects.toThrow('hybrid_artifacts_course_scope_fkey');
  await expect(db.query('update courses set hybrid_organization_id=$1 where id=$2', [otherOrg, course]))
    .rejects.toThrow('hybrid_artifacts_course_scope_fkey');
});

it('el upsert directo legacy no puede devolver un curso v2 al estado pendiente', async () => {
  await db.exec('set role service_role');
  try {
    await expect(db.query(`insert into courses(id, title, slug, approval_status) values($1,'v1','hibrido','pending')
      on conflict (slug) do update set approval_status = excluded.approval_status`, [id(9)]))
      .rejects.toThrow('COURSE_IMPORT_TARGET_MANAGED_BY_V2');
    await db.query("update courses set approval_status='pending' where id=$1", [legacy]);
    await db.query("update courses set approval_status='approved' where id=$1", [legacy]);
  } finally {
    await db.exec('reset role');
  }
});
