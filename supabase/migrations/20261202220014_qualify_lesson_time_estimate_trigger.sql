-- SofLIA Learning. Conserva el cálculo de tiempo durante la aprobación híbrida.
-- El RPC usa un search_path vacío. Se califican las referencias de la cadena
-- de estimaciones sin cambiar los permisos ni la lógica de los triggers.
begin;

do $migration$
declare
  target record;
  routine regprocedure;
  rule text[];
  old_body text;
  new_body text;
  definition text;
  body_position integer;
begin
  if pg_catalog.to_regprocedure('public.trigger_update_lesson_time_on_lesson_change()') is null then
    return;
  end if;

  for target in
    select * from (values
      ('public.trigger_update_lesson_time_on_lesson_change()', array[
        'perform:update_lesson_time_estimate', 'delete from:lesson_time_estimates'
      ]),
      ('public.update_lesson_time_estimate(uuid)', array[
        'from:course_lessons', 'from:lesson_activities', 'from:lesson_materials',
        'insert into:lesson_time_estimates'
      ]),
      ('public.trigger_update_lesson_time_on_activity_change()', array[
        'perform:update_lesson_time_estimate'
      ]),
      ('public.trigger_update_lesson_time_on_material_change()', array[
        'perform:update_lesson_time_estimate'
      ]),
      ('public.recalculate_lesson_duration()', array[
        'update:course_lessons', 'from:lesson_materials', 'from:lesson_activities',
        'update:course_modules', 'from:course_lessons'
      ]),
      ('public.recalculate_lesson_on_update()', array[
        'from:lesson_materials', 'from:lesson_activities'
      ]),
      ('public.update_module_after_lesson_change()', array[
        'update:course_modules', 'from:course_lessons'
      ])
    ) as targets(signature, references_to_qualify)
  loop
    routine := pg_catalog.to_regprocedure(target.signature);
    if routine is null then
      raise exception 'Falta la función % en la cadena de estimación de Learning', target.signature;
    end if;

    select p.prosrc, pg_catalog.pg_get_functiondef(p.oid) into strict old_body, definition
    from pg_catalog.pg_proc p where p.oid = routine and p.prokind = 'f';
    new_body := old_body;
    for rule in
      select pg_catalog.string_to_array(reference, ':') from pg_catalog.unnest(target.references_to_qualify) reference
    loop
      if new_body !~* ('\m' || rule[1] || '[[:space:]]+(public[.])?' || rule[2] || '\M') then
        raise exception 'Referencia inesperada en %: %', target.signature, rule[2];
      end if;
      new_body := pg_catalog.regexp_replace(
        new_body, '(\m' || rule[1] || '[[:space:]]+)' || rule[2] || '\M', '\1public.' || rule[2], 'gi'
      );
    end loop;

    if new_body <> old_body then
      body_position := pg_catalog.strpos(definition, old_body);
      if body_position = 0 or pg_catalog.strpos(
        pg_catalog.substr(definition, body_position + pg_catalog.length(old_body)), old_body
      ) <> 0 then
        raise exception 'No se pudo localizar el cuerpo de % de forma inequívoca', target.signature;
      end if;

      -- CREATE OR REPLACE conserva identidad, propietario y ACL.
      execute overlay(definition placing new_body from body_position for pg_catalog.length(old_body));
    end if;
  end loop;
end;
$migration$;

commit;
