// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const migration = readFileSync(
  '../../supabase/migrations/20261202220014_qualify_lesson_time_estimate_trigger.sql',
  'utf8',
);
const lessonId = '10000000-0000-4000-8000-000000000001';

it('permite aprobar con un search_path vacío y conserva el cálculo, los atributos y los permisos', async () => {
  const db = new PGlite();
  try {
    await db.exec(/* sql */ String.raw`
      create role authenticated;
      create table public.course_lessons(lesson_id uuid primary key);
      create table public.lesson_time_estimates(lesson_id uuid primary key);
      create table public.lesson_activities(lesson_id uuid);
      create table public.lesson_materials(lesson_id uuid);
      create table public.course_modules(lesson_id uuid);
      create function public.update_lesson_time_estimate(p_lesson_id uuid) returns void
      language plpgsql as $$
      begin
        insert into lesson_time_estimates
        select lesson_id from course_lessons where lesson_id = p_lesson_id on conflict do nothing;
        perform 1 from lesson_activities;
        perform 1 from lesson_materials;
      end;
      $$;
      create function public.trigger_update_lesson_time_on_lesson_change() returns trigger
      language plpgsql as $$
      begin
        if TG_OP = 'DELETE' then
          delete from lesson_time_estimates where lesson_id = OLD.lesson_id;
          return OLD;
        end if;
        perform update_lesson_time_estimate(NEW.lesson_id);
        return NEW;
      end;
      $$;
      create function public.trigger_update_lesson_time_on_activity_change() returns trigger
      language plpgsql as $$ begin perform update_lesson_time_estimate(NEW.lesson_id); return NEW; end; $$;
      create function public.trigger_update_lesson_time_on_material_change() returns trigger
      language plpgsql as $$ begin perform update_lesson_time_estimate(NEW.lesson_id); return NEW; end; $$;
      create function public.recalculate_lesson_duration() returns trigger language plpgsql as $$
      begin
        update course_lessons set lesson_id = NEW.lesson_id where lesson_id = NEW.lesson_id;
        perform 1 from lesson_materials;
        perform 1 from lesson_activities;
        update course_modules set lesson_id = NEW.lesson_id
        where lesson_id in (select lesson_id from course_lessons);
        return NEW;
      end; $$;
      create function public.recalculate_lesson_on_update() returns trigger language plpgsql as $$
      begin perform 1 from lesson_materials; perform 1 from lesson_activities; return NEW; end; $$;
      create function public.update_module_after_lesson_change() returns trigger language plpgsql as $$
      begin
        update course_modules set lesson_id = NEW.lesson_id
        where lesson_id in (select lesson_id from course_lessons);
        return NEW;
      end; $$;
      revoke all on function public.trigger_update_lesson_time_on_lesson_change() from public;
      create trigger lesson_changed after insert or delete on public.course_lessons for each row
      execute function public.trigger_update_lesson_time_on_lesson_change();
      create trigger activity_changed after insert on public.lesson_activities for each row
      execute function public.trigger_update_lesson_time_on_activity_change();
      create trigger material_changed after insert on public.lesson_materials for each row
      execute function public.trigger_update_lesson_time_on_material_change();
      create function public.approve_test_publication(p_lesson_id uuid) returns void
      language sql security definer set search_path = '' as $$
        insert into public.course_lessons values (p_lesson_id);
        insert into public.lesson_activities values (p_lesson_id);
        insert into public.lesson_materials values (p_lesson_id);
      $$;
    `);
    const approve = () => db.query('select public.approve_test_publication($1::uuid)', [lessonId]);
    const triggerIdentity = () => db.query(/* sql */ String.raw`
      select oid, proowner, prosecdef, proconfig, proacl::text
      from pg_proc
      where oid = 'public.trigger_update_lesson_time_on_lesson_change()'::regprocedure
    `);
    const before = (await triggerIdentity()).rows;

    await expect(approve()).rejects.toMatchObject({ code: '42883' });
    expect((await db.query('select lesson_id from public.course_lessons')).rows).toEqual([]);

    await db.exec(migration);
    await db.exec(migration);
    await approve();
    expect((await db.query('select lesson_id from public.lesson_time_estimates')).rows)
      .toEqual([{ lesson_id: lessonId }]);
    expect((await triggerIdentity()).rows).toEqual(before);
  } finally {
    await db.close();
  }
}, 30_000);

it('omite un trigger ausente y rechaza una definición existente sin la dependencia esperada', async () => {
  const db = new PGlite();
  try {
    await db.exec(migration);
    await db.exec(`
      create function public.trigger_update_lesson_time_on_lesson_change() returns trigger
      language plpgsql as $$
      begin
        if TG_OP = 'DELETE' then
          delete from lesson_time_estimates where lesson_id = OLD.lesson_id;
          return OLD;
        end if;
        perform update_lesson_time_estimate(NEW.lesson_id);
        return NEW;
      end $$;
    `);
    await expect(db.exec(migration)).rejects.toThrow('Falta la función public.update_lesson_time_estimate(uuid)');
    await db.exec('rollback');
  } finally {
    await db.close();
  }
}, 30_000);
