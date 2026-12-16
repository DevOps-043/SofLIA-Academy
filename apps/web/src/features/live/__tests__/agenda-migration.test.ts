// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("la bandeja privada no permite lectura directa ni sustituir revisiones más recientes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create table organizations (id uuid primary key); create table users(id uuid primary key);
      insert into organizations values ('00000000-0000-4000-8000-000000000001');
      insert into users values ('00000000-0000-4000-8000-000000000002');`);
    const sql = readFileSync(resolve(process.cwd(), "../../supabase/migrations/20261216154000_live_agenda_proposals.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    await db.exec("set role service_role");
    const insert = `insert into live_agenda_proposals(organization_id,instructor_id,artifact_id,revision,title,agenda)
      values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',2,'Curso','{"sessions":[{}]}')
      on conflict(organization_id,instructor_id,artifact_id) do update set revision=excluded.revision`;
    await db.exec(insert);
    await db.exec(insert);
    await expect(db.exec("update live_agenda_proposals set revision=1")).rejects.toThrow(/LIVE_AGENDA_STALE/);
    await expect(db.exec("update live_agenda_proposals set title='Cambio'")).rejects.toThrow(/LIVE_AGENDA_STALE/);
    await db.exec("update live_agenda_proposals set revision=3");
    await db.exec("set role authenticated");
    await expect(db.exec("select * from live_agenda_proposals")).rejects.toThrow(/permission denied/);
  } finally { await db.close(); }
}, 30000);

it("la guarda se instala dos veces y distingue reservas contiguas, canceladas y de otra organización", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create table live_sessions (id int primary key, organization_id int, instructor_id int, starts_at timestamptz,
        duration_minutes int, status text);`);
    const sql = readFileSync(resolve(process.cwd(), "../../supabase/migrations/20261216153000_live_instructor_schedule_guard.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`insert into live_sessions values
      (1,1,1,'2030-01-01 10:00Z',60,'scheduled'),
      (2,1,1,'2030-01-01 11:00Z',60,'scheduled'),
      (3,2,1,'2030-01-01 10:00Z',60,'scheduled'),
      (4,1,2,'2030-01-01 10:00Z',60,'scheduled');`);
    await expect(db.exec("update live_sessions set duration_minutes=61 where id=1")).rejects.toThrow(/LIVE_INSTRUCTOR_CONFLICT/);
    const insert = "insert into live_sessions values(5,1,1,'2030-01-01 10:30Z',30,'scheduled')";
    await expect(db.exec(insert)).rejects.toThrow(/LIVE_INSTRUCTOR_CONFLICT/);
    await db.exec("update live_sessions set status='cancelled' where id=1");
    await db.exec(insert);
  } finally { await db.close(); }
}, 30000);
