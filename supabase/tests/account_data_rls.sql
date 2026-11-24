-- Run against a disposable database after the migration. All fixtures roll back.
begin;

-- Verify the catalog for every owned table and both Data API roles.
do $$
declare
  relation text;
  table_oid oid;
  owner_column smallint;
  privilege text;
begin
  foreach relation in array array[
    'nutrition_profiles',
    'nutrition_targets',
    'user_preferences',
    'weight_measurements',
    'food_records',
    'recipes',
    'recipe_ingredients',
    'recipe_favorites',
    'meal_plans',
    'planned_meals',
    'diary_entries',
    'planner_preferences',
    'shopping_lists',
    'shopping_items'
  ] loop
    table_oid := to_regclass(format('public.%I', relation));
    if table_oid is null or not exists (
      select 1 from pg_class where oid = table_oid and relrowsecurity
    ) then
      raise exception 'Missing table or RLS: %', relation;
    end if;
    select attnum into owner_column from pg_attribute
    where attrelid = table_oid and attname = 'owner_id' and attnotnull and atttypid = 'uuid'::regtype;
    if owner_column is null or not exists (
      select 1 from pg_constraint where conrelid = table_oid and contype = 'f'
      and conkey = array[owner_column] and confrelid = 'auth.users'::regclass
      and confdeltype = 'c' and convalidated
    ) or not exists (
      select 1 from pg_constraint where conrelid = table_oid and contype = 'p'
      and conkey[1] = owner_column
    ) then
      raise exception 'Missing owner foreign key or scoped primary key: %', relation;
    end if;
    if exists (
      select 1 from pg_constraint as fk
      join pg_class as parent on parent.oid = fk.confrelid
      join pg_attribute as parent_owner on parent_owner.attrelid = parent.oid
        and parent_owner.attname = 'owner_id'
      where fk.conrelid = table_oid and fk.contype = 'f' and parent.relnamespace = 'public'::regnamespace
        and (fk.conkey[1] <> owner_column or fk.confkey[1] <> parent_owner.attnum or not fk.convalidated)
    ) then
      raise exception 'Unscoped foreign key: %', relation;
    end if;
    if (
      select count(*) from pg_policies where schemaname = 'public' and tablename = relation
        and roles = array['authenticated'::name] and (
          (permissive = 'PERMISSIVE' and policyname in ('own_select', 'own_insert', 'own_update', 'own_delete'))
          or (permissive = 'RESTRICTIVE' and policyname = 'permanent_account_only' and cmd = 'ALL')
        )
    ) <> 5 then
      raise exception 'Missing account policies: %', relation;
    end if;

    foreach privilege in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege('anon', table_oid, privilege)
        or has_table_privilege('authenticated', table_oid, privilege || ' WITH GRANT OPTION')
        or has_table_privilege('authenticated', table_oid, privilege)
          <> (privilege in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) then
        raise exception 'Unexpected % privilege on %', privilege, relation;
      end if;
    end loop;
    if current_setting('server_version_num')::integer >= 170000 then
      if has_table_privilege('anon', table_oid, 'MAINTAIN')
        or has_table_privilege('authenticated', table_oid, 'MAINTAIN') then
        raise exception 'Unexpected MAINTAIN privilege on %', relation;
      end if;
    end if;
  end loop;

  if has_function_privilege('anon', 'public.pohudel_revision()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.pohudel_revision()', 'EXECUTE') then
    raise exception 'Internal revision trigger is executable by a Data API role';
  end if;

  if (
    select count(*) from pg_index as idx join pg_class as rel on rel.oid = idx.indexrelid
    where rel.relnamespace = 'public'::regnamespace and idx.indisvalid and idx.indisready
    and (rel.relname in ('diary_day_slot', 'planned_day_slot', 'planned_recipe', 'favorites_recipe',
      'diary_food', 'diary_linked_plan', 'shopping_owner_list')
    or (rel.relname in ('active_diary_plan_link', 'active_diary_copy')
      and idx.indisunique and idx.indpred is not null))
  ) <> 9 then
    raise exception 'Missing or invalid application index';
  end if;
end;
$$;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'phase5-user-a@example.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'phase5-user-b@example.invalid');

set local role authenticated;
select set_config('request.jwt.claims', '{"is_anonymous":false}', true);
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

-- Supabase anonymous sign-ins also use the authenticated database role.
select set_config('request.jwt.claims', '{"is_anonymous":true}', true);
do $$
begin
  if exists (select 1 from public.weight_measurements) then
    raise exception 'An anonymous Auth session could read its own protected row';
  end if;
  begin
    insert into public.weight_measurements(owner_id, day, weight_kg)
    values ((select auth.uid()), '2026-11-25', 70);
    raise exception 'An anonymous Auth session could create a protected row';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claims', '{}', true);
do $$
begin
  if exists (select 1 from public.weight_measurements) then
    raise exception 'A session without the required claim could access private data';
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

-- Auth hard deletion uses the database cascades, with other owners unaffected.
reset role;
delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
do $$
begin
  if exists (select 1 from public.weight_measurements where owner_id = '00000000-0000-4000-8000-000000000001')
    or exists (select 1 from public.diary_entries where owner_id = '00000000-0000-4000-8000-000000000001')
    or exists (select 1 from auth.users where id = '00000000-0000-4000-8000-000000000001') then
    raise exception 'Hard delete left user A data';
  end if;
  if not exists (select 1 from auth.users where id = '00000000-0000-4000-8000-000000000002')
    or not exists (select 1 from public.weight_measurements where owner_id = '00000000-0000-4000-8000-000000000002')
    or not exists (select 1 from public.planned_meals where owner_id = '00000000-0000-4000-8000-000000000002') then
    raise exception 'Hard delete changed user B data';
  end if;
end;
$$;

rollback;
