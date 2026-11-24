-- Run against a disposable database after the migration. All fixtures roll back.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'phase5-user-a@example.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'phase5-user-b@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);

insert into public.weight_measurements(owner_id, day, weight_kg)
values ((select auth.uid()), '2026-11-24', 72);
insert into public.recipes (
  owner_id, id, name, description, slots, steps, servings, grams_per_serving,
  calories_per_serving, protein_grams_per_serving, fat_grams_per_serving, carbohydrate_grams_per_serving
) values (
  (select auth.uid()), '10000000-0000-4000-8000-000000000002', '{"en":"B"}', '{}',
  '{lunch}', '[]', 1, 100, 100, 5, 3, 13
);
insert into public.meal_plans(owner_id, day) values ((select auth.uid()), '2026-11-24');
insert into public.planned_meals(owner_id, id, day, slot, recipe_key, recipe_id, recipe_snapshot, servings)
values ((select auth.uid()), '20000000-0000-4000-8000-000000000002', '2026-11-24', 'lunch',
  '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '{}', 1);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);

insert into public.weight_measurements(owner_id, day, weight_kg, revision)
values ((select auth.uid()), '2026-11-24', 68, 999);
insert into public.meal_plans(owner_id, day) values ((select auth.uid()), '2026-11-24');
insert into public.planned_meals(owner_id, id, day, slot, recipe_key, recipe_snapshot, servings)
values ((select auth.uid()), '20000000-0000-4000-8000-000000000001', '2026-11-24', 'breakfast',
  'starter-banana-oats', '{}', 1);

do $$
declare affected integer;
begin
  if (select count(*) from public.weight_measurements) <> 1 or
    (select revision from public.weight_measurements) <> 1 then
    raise exception 'Expected own weight only and server-controlled initial revision';
  end if;
  update public.weight_measurements set weight_kg = 69, revision = 500;
  get diagnostics affected = row_count;
  if affected <> 1 or (select revision from public.weight_measurements) <> 2 then
    raise exception 'Expected only the own row to update and its revision to increment';
  end if;
  update public.weight_measurements set weight_kg = 10
    where owner_id = '00000000-0000-4000-8000-000000000002';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Cross-account update succeeded'; end if;
  delete from public.weight_measurements where owner_id = '00000000-0000-4000-8000-000000000002';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Cross-account delete succeeded'; end if;

  begin
    insert into public.weight_measurements(owner_id, day, weight_kg)
    values ('00000000-0000-4000-8000-000000000002', '2026-11-25', 50);
    raise exception 'Cross-account insert succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.weight_measurements set owner_id = '00000000-0000-4000-8000-000000000002';
    raise exception 'Owner reassignment succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.recipe_ingredients(owner_id, recipe_id, position, name, amount, unit)
    values ((select auth.uid()), '10000000-0000-4000-8000-000000000002', 0, '{}', 1, 'g');
    raise exception 'Cross-account ingredient reference succeeded';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.diary_entries(owner_id, id, day, slot, food_snapshot, portion_grams, plan_entry_id, linked_plan_id)
    values ((select auth.uid()), '30000000-0000-4000-8000-000000000001', '2026-11-24',
      'breakfast', '{}', 100, '20000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002');
    raise exception 'Cross-account diary plan reference succeeded';
  exception when foreign_key_violation then null;
  end;
end;
$$;

insert into public.diary_entries(owner_id, id, day, slot, food_snapshot, portion_grams, plan_entry_id, linked_plan_id)
values ((select auth.uid()), '30000000-0000-4000-8000-000000000001', '2026-11-24',
  'breakfast', '{}', 100, '20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001');

do $$
begin
  begin
    insert into public.diary_entries(owner_id, id, day, slot, food_snapshot, portion_grams, plan_entry_id)
    values ((select auth.uid()), '30000000-0000-4000-8000-000000000002', '2026-11-24',
      'breakfast', '{}', 100, '20000000-0000-4000-8000-000000000001');
    raise exception 'Duplicate diary plan link succeeded';
  exception when unique_violation then null;
  end;

  delete from public.meal_plans where day = '2026-11-24';
  if not exists (select 1 from public.diary_entries
    where plan_entry_id = '20000000-0000-4000-8000-000000000001' and linked_plan_id is null) then
    raise exception 'Deleting plan lost the diary entry or its provenance';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
do $$
begin
  if (select count(*) from public.weight_measurements) <> 1 or
    (select weight_kg from public.weight_measurements) <> 72 or
    (select count(*) from public.planned_meals) <> 1 or
    exists (select 1 from public.diary_entries) then
    raise exception 'Expected B to see only their unchanged data';
  end if;
end;
$$;

set local role anon;
do $$
begin
  begin
    perform 1 from public.weight_measurements;
    raise exception 'Anonymous access succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
