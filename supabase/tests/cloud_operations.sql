-- Development-only fixture. Never run against a project with user data.
begin;

insert into auth.users(id,email) values
  ('00000000-0000-4000-8000-0000000000a1','cloud-fixture-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b1','cloud-fixture-b@example.invalid');

do $$
begin
  if has_function_privilege('anon','public.pohudel_cloud_read(uuid,text,jsonb,jsonb,text,integer,date,date,text,boolean)','execute')
    or has_function_privilege('anon','public.pohudel_cloud_write(uuid,jsonb,jsonb)','execute')
    or has_function_privilege('anon','public.pohudel_cloud_settings(uuid)','execute')
    or has_function_privilege('anon','public.pohudel_log_planned_meal(uuid,uuid,text,uuid,jsonb,public.pohudel_positive)','execute')
    or has_function_privilege('anon','public.pohudel_cloud_logged_meals(uuid,uuid[])','execute')
    or has_sequence_privilege('anon','public.pohudel_change_sequence','usage') then
      raise exception 'Unexpected anonymous privileges';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims','{"is_anonymous":false}',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000a1',true);

do $$
declare
  caller uuid := auth.uid();
  result jsonb;
  row_data jsonb;
  relation text;
  revision bigint;
  cursor bigint;
  recipe_id uuid := '10000000-0000-4000-8000-0000000000a1';
  plan_id uuid := '20000000-0000-4000-8000-0000000000a1';
begin
  result := public.pohudel_cloud_write(caller, '[
    {"table":"nutrition_profiles","action":"create","fields":{"sex":"female","age":30,"height_cm":170,"weight_kg":66,"activity":"light","goal":"maintenance","weekly_rate_kg":0,"target_preference":"standard"}},
    {"table":"nutrition_targets","action":"create","fields":{"kind":"custom","calories":2100,"protein_grams":123.5,"fat_grams":61.25,"carbohydrate_grams":200.5}},
    {"table":"user_preferences","action":"create","fields":{"goal_configuration":{"mode":"custom","custom":{"calories":2100,"proteinGrams":123.5,"fatGrams":61.25,"carbohydrateGrams":200.5},"history":[]}}},
    {"table":"weight_measurements","action":"create","key":{"day":"2024-02-29"},"fields":{"weight_kg":66.125}},
    {"table":"food_records","action":"create","key":{"id":"cloud-food"},"fields":{"name":"Fixture","source":"custom","calories_per_100g":100,"protein_grams_per_100g":4,"fat_grams_per_100g":5,"carbohydrate_grams_per_100g":6}},
    {"table":"diary_entries","action":"create","key":{"id":"30000000-0000-4000-8000-0000000000a1"},"fields":{"day":"2024-02-29","slot":"breakfast","food_id":"cloud-food","food_snapshot":{},"portion_grams":33.125}},
    {"table":"recipes","action":"create","key":{"id":"10000000-0000-4000-8000-0000000000a1"},"fields":{"name":{"en":"Fixture"},"description":{},"slots":["breakfast"],"steps":[{"en":"Mix"}],"servings":1,"grams_per_serving":100,"calories_per_serving":100,"protein_grams_per_serving":4,"carbohydrate_grams_per_serving":6,"fat_grams_per_serving":5}},
    {"table":"recipe_ingredients","action":"create","key":{"recipe_id":"10000000-0000-4000-8000-0000000000a1","position":0},"fields":{"name":{"en":"Oats"},"amount":90,"unit":"g"}},
    {"table":"recipe_favorites","action":"create","key":{"recipe_key":"10000000-0000-4000-8000-0000000000a1"},"fields":{"recipe_id":"10000000-0000-4000-8000-0000000000a1"}},
    {"table":"meal_plans","action":"create","key":{"day":"2024-02-29"}},
    {"table":"planned_meals","action":"create","key":{"id":"20000000-0000-4000-8000-0000000000a1"},"fields":{"day":"2024-02-29","slot":"lunch","recipe_key":"10000000-0000-4000-8000-0000000000a1","recipe_id":"10000000-0000-4000-8000-0000000000a1","recipe_snapshot":{},"servings":1}},
    {"table":"planner_preferences","action":"create","fields":{"slots":["breakfast"],"difficulty":"any","variety":"balanced"}},
    {"table":"shopping_lists","action":"create","key":{"list_key":"fixture"}},
    {"table":"shopping_items","action":"create","key":{"id":"40000000-0000-4000-8000-0000000000a1"},"fields":{"list_key":"fixture","name":{"en":"Oats"},"amount":99.25,"unit":"g"}}
  ]'::jsonb);
  if jsonb_array_length(result) <> 14
    or result -> 3 ->> 'revision' <> '1'
    or (result -> 3 ->> 'change_seq')::bigint <= 0 then raise exception 'Missing write result'; end if;

  foreach relation in array array[
    'nutrition_profiles','nutrition_targets','user_preferences','weight_measurements',
    'food_records','diary_entries','recipes','recipe_ingredients','recipe_favorites',
    'meal_plans','planned_meals','planner_preferences','shopping_lists','shopping_items'
  ] loop
    if jsonb_array_length(public.pohudel_cloud_read(caller,relation)) <> 1 then
      raise exception 'Missing active record in %',relation;
    end if;
  end loop;
  result := public.pohudel_cloud_settings(caller);
  if result -> 'preferences' ->> 'language' is not null or result -> 'target' ->> 'kind' <> 'custom' then
    raise exception 'Account goals or device language misrepresented';
  end if;

  result := public.pohudel_cloud_write(caller,'[
    {"table":"weight_measurements","action":"create","key":{"day":"2024-03-01"},"fields":{"weight_kg":66}},
    {"table":"weight_measurements","action":"update","key":{"day":"2024-02-29"},"fields":{"note":"Updated"},"expected":"1"}
  ]');
  revision := (result -> 1 ->> 'revision')::bigint;
  cursor := (result -> 1 ->> 'change_seq')::bigint;
  if revision <> 2 then raise exception 'Expected revision two'; end if;
  row_data := public.pohudel_cloud_read(caller,'weight_measurements',after_key => '{"day":"2024-02-29"}',page_size => 1) -> 0;
  if row_data ->> 'day' <> '2024-03-01' then raise exception 'Date keyset failed'; end if;
  result := public.pohudel_cloud_read(caller,'diary_entries',from_day => '2024-02-29',through_day => '2024-02-29');
  if result -> 0 ->> 'portion_grams' <> '33.125' then raise exception 'Lost date or precision'; end if;
  begin
    perform public.pohudel_cloud_write(caller,'[{"table":"weight_measurements","action":"update","key":{"day":"2024-02-29"},"fields":{"note":"stale"},"expected":"1"}]');
    raise exception 'Expected stale conflict';
  exception when sqlstate 'PT409' then null;
  end;
  result := public.pohudel_cloud_read(caller,'weight_measurements',lookup => '{"day":"2024-02-29"}');
  if result -> 0 ->> 'note' <> 'Updated' then raise exception 'Conflict overwrote record'; end if;

  begin
    perform public.pohudel_cloud_write(caller,'[
      {"table":"meal_plans","action":"create","key":{"day":"2024-04-01"}},
      {"table":"recipe_ingredients","action":"create","key":{"recipe_id":"10000000-0000-4000-8000-0000000000b1","position":0},"fields":{"name":{},"amount":2,"unit":"g"}}
    ]');
    raise exception 'Bad batch accepted';
  exception when foreign_key_violation then null;
  end;
  if public.pohudel_cloud_read(caller,'meal_plans',lookup => '{"day":"2024-04-01"}') <> '[]'::jsonb then
    raise exception 'Batch did not roll back';
  end if;

  begin
    perform public.pohudel_cloud_write(caller,
      '[{"table":"recipe_ingredients","action":"update","key":{"recipe_id":"10000000-0000-4000-8000-0000000000a1","position":0},"fields":{"amount":70},"expected":"1"}]',
      jsonb_build_object('id',recipe_id,'revisions','{}'::jsonb));
    raise exception 'Ingredient replacement accepted an incomplete base collection';
  exception when sqlstate 'PT409' then null;
  end;
  result := public.pohudel_cloud_write(caller,
    '[{"table":"recipe_ingredients","action":"update","key":{"recipe_id":"10000000-0000-4000-8000-0000000000a1","position":0},"fields":{"amount":70},"expected":"1"}]',
    jsonb_build_object('id',recipe_id,'revisions','{"0":"1"}'::jsonb));
  if result -> 0 ->> 'revision' <> '2' then raise exception 'Ingredient update was not persisted'; end if;

  row_data := public.pohudel_log_planned_meal(caller,plan_id,'1','50000000-0000-4000-8000-0000000000a1','{}',100);
  result := public.pohudel_log_planned_meal(caller,plan_id,'1','90000000-0000-4000-8000-0000000000a1','{}',500);
  if result <> row_data or result ->> 'portion_grams' <> '100' then
    raise exception 'Planner logging retried with a duplicate or changed snapshot';
  end if;
  if public.pohudel_cloud_logged_meals(caller,array[plan_id]) <> jsonb_build_array(plan_id) then
    raise exception 'Logged status is not derived from active diary entries';
  end if;
  perform public.pohudel_cloud_write(caller,'[
    {"table":"meal_plans","action":"remove","key":{"day":"2024-02-29"},"expected":"1"},
    {"table":"shopping_lists","action":"remove","key":{"list_key":"fixture"},"expected":"1"},
    {"table":"recipes","action":"remove","key":{"id":"10000000-0000-4000-8000-0000000000a1"},"expected":"1"},
    {"table":"weight_measurements","action":"remove","key":{"day":"2024-02-29"},"expected":"2"}
  ]');
  if public.pohudel_cloud_read(caller,'planned_meals') <> '[]'::jsonb
    or public.pohudel_cloud_read(caller,'shopping_items') <> '[]'::jsonb
    or public.pohudel_cloud_read(caller,'recipe_favorites') <> '[]'::jsonb
    or public.pohudel_cloud_read(caller,'recipe_ingredients',parent_key => recipe_id::text) <> '[]'::jsonb
    or jsonb_array_length(public.pohudel_cloud_read(caller,'diary_entries')) <> 2 then
    raise exception 'Parent removal left active children or lost diary history';
  end if;
  row_data := public.pohudel_cloud_read(caller,'weight_measurements',after_change => cursor::text) -> 0;
  if row_data ->> 'deleted_at' is null or row_data ->> 'revision' <> '3' then raise exception 'Missing tombstone'; end if;
  begin
    perform public.pohudel_cloud_write(caller,'[{"table":"weight_measurements","action":"update","key":{"day":"2024-02-29"},"fields":{},"expected":"3"}]');
    raise exception 'Accidentally resurrected a tombstone';
  exception when sqlstate 'PT410' then null;
  end;
  perform public.pohudel_cloud_write(caller,'[{"table":"weight_measurements","action":"restore","key":{"day":"2024-02-29"},"fields":{"weight_kg":65.75},"expected":"3"}]');
  if not exists (select 1 from public.weight_measurements as measurement
    where measurement.day = '2024-02-29' and measurement.revision = 4 and measurement.deleted_at is null) then
    raise exception 'Explicit restore failed';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000b1',true);
do $$
declare caller uuid := auth.uid();
begin
  if public.pohudel_cloud_read(caller,'weight_measurements') <> '[]'::jsonb then raise exception 'Cross-owner read'; end if;
  begin
    perform public.pohudel_cloud_write(caller,'[{"table":"weight_measurements","action":"update","key":{"day":"2024-02-29"},"fields":{"weight_kg":99},"expected":"4"}]');
    raise exception 'Cross-owner write';
  exception when sqlstate 'PT404' then null;
  end;
  begin
    perform public.pohudel_cloud_write(caller,'[{"table":"weight_measurements","action":"remove","key":{"day":"2024-02-29"},"expected":"4"}]');
    raise exception 'Cross-owner removal';
  exception when sqlstate 'PT404' then null;
  end;
  begin
    perform public.pohudel_cloud_read('00000000-0000-4000-8000-0000000000a1','weight_measurements');
    raise exception 'Owner impersonation';
  exception when sqlstate 'PT403' then null;
  end;
  begin
    perform public.pohudel_cloud_write(caller,'[{"table":"recipe_favorites","action":"create","key":{"recipe_key":"10000000-0000-4000-8000-0000000000a1"},"fields":{"recipe_id":"10000000-0000-4000-8000-0000000000a1"}}]');
    raise exception 'Cross-owner recipe reference';
  exception when foreign_key_violation then null;
  end;
end;
$$;

select set_config('request.jwt.claims','{"is_anonymous":true}',true);
do $$
begin
  perform public.pohudel_cloud_read(auth.uid(),'user_preferences');
  raise exception 'Anonymous Auth could invoke an account operation';
exception when sqlstate 'PT403' then null;
end;
$$;
rollback;

