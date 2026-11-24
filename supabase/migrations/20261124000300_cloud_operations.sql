-- Account-scoped Data API operations, with a commit-ordered latest-state change cursor.
begin;

alter table public.user_preferences
  alter column language drop not null,
  add column goal_configuration jsonb
    check (goal_configuration is null or jsonb_typeof(goal_configuration) = 'object');

alter table public.nutrition_targets
  drop constraint nutrition_targets_kind_check,
  drop constraint nutrition_targets_reason_check,
  drop constraint nutrition_targets_check,
  add constraint nutrition_targets_values_check check (
    (kind in ('calculated', 'custom') and reason is null and calories is not null
      and protein_grams is not null and fat_grams is not null and carbohydrate_grams is not null
      and ((kind = 'calculated' and bmr is not null and tdee is not null and rate_limited is not null)
        or (kind = 'custom' and bmr is null and tdee is null and rate_limited is null
          and calories between 1000 and 15000 and calories = trunc(calories)
          and greatest(protein_grams, fat_grams, carbohydrate_grams) <= 1500)))
    or (kind = 'tracking-only' and reason is not null and reason in ('age', 'preference', 'low-weight', 'energy', 'none')
      and calories is null and protein_grams is null and fat_grams is null
      and carbohydrate_grams is null and bmr is null and tdee is null and rate_limited is null)
  );

create sequence public.pohudel_change_sequence;
revoke all on sequence public.pohudel_change_sequence from public, anon, authenticated;
grant usage on sequence public.pohudel_change_sequence to authenticated;

create function public.pohudel_change_stamp() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pohudel:' || new.owner_id::text, 0));
  if tg_op = 'UPDATE' and new.owner_id <> old.owner_id then
    raise insufficient_privilege using message = 'immutable_owner';
  end if;
  if tg_op = 'UPDATE' and exists (
    select 1 from unnest(public.pohudel_cloud_keys(tg_table_name)) pk
      where to_jsonb(new) -> pk is distinct from to_jsonb(old) -> pk
  ) then
    raise sqlstate 'PT422' using message = 'immutable_key';
  end if;
  new.change_seq := nextval('public.pohudel_change_sequence');
  return new;
end;
$$;
revoke all on function public.pohudel_change_stamp() from public, anon, authenticated;

-- Return only known application relations and corresponding primary keys beyond owner_id.
create function public.pohudel_cloud_keys(relation text) returns text[]
language sql immutable security invoker set search_path = '' as $$
  select case relation
    when 'nutrition_profiles' then '{}'::text[]
    when 'nutrition_targets' then '{}'::text[]
    when 'user_preferences' then '{}'::text[]
    when 'planner_preferences' then '{}'::text[]
    when 'weight_measurements' then array['day']
    when 'meal_plans' then array['day']
    when 'recipes' then array['id']
    when 'food_records' then array['id']
    when 'diary_entries' then array['id']
    when 'planned_meals' then array['id']
    when 'shopping_items' then array['id']
    when 'shopping_lists' then array['list_key']
    when 'recipe_favorites' then array['recipe_key']
    when 'recipe_ingredients' then array['recipe_id', 'position']
  end
$$;
revoke all on function public.pohudel_cloud_keys(text) from public, anon, authenticated;
grant execute on function public.pohudel_cloud_keys(text) to authenticated;

do $$
declare relation text;
begin
  foreach relation in array array[
    'nutrition_profiles', 'nutrition_targets', 'user_preferences', 'planner_preferences',
    'weight_measurements', 'meal_plans', 'recipes', 'food_records', 'diary_entries',
    'planned_meals', 'shopping_items', 'shopping_lists', 'recipe_favorites', 'recipe_ingredients'
  ] loop
    -- Existing records have a baseline sequence of zero. Bootstrap using the primary-key listing.
    execute format('alter table public.%I add column change_seq bigint not null default 0', relation);
    execute format('create index %I on public.%I (owner_id, change_seq) where change_seq > 0',
      relation || '_owner_changes', relation);
    execute format('create trigger a_cloud_change_stamp before insert or update on public.%I
      for each row execute function public.pohudel_change_stamp()', relation);
  end loop;
end;
$$;

create function public.pohudel_cloud_owner(expected_owner uuid) returns uuid
language plpgsql stable security invoker set search_path = '' as $$
declare caller uuid := auth.uid();
begin
  if caller is null then raise sqlstate 'PT401' using message = 'authentication_required'; end if;
  if caller is distinct from expected_owner or
    (auth.jwt() -> 'is_anonymous') is distinct from 'false'::jsonb then
    raise sqlstate 'PT403' using message = 'account_scope_mismatch';
  end if;
  return caller;
end;
$$;
revoke all on function public.pohudel_cloud_owner(uuid) from public, anon, authenticated;
grant execute on function public.pohudel_cloud_owner(uuid) to authenticated;

create function public.pohudel_cloud_read(
  expected_owner uuid, relation text, lookup jsonb default null, after_key jsonb default null,
  after_change text default null, page_size integer default 50,
  from_day date default null, through_day date default null,
  parent_key text default null, include_deleted boolean default false
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  caller uuid := public.pohudel_cloud_owner(expected_owner);
  keys text[] := public.pohudel_cloud_keys(relation);
  key jsonb := coalesce(lookup, after_key, '{}'::jsonb);
  predicates text := 'r.owner_id = $1';
  ordering text := 'r.owner_id';
  row_keys text;
  bound_keys text;
  response jsonb;
begin
  if keys is null or page_size is null or page_size not between 1 and 101
    or num_nonnulls(lookup, after_key, after_change) > 1
    or (after_change is not null and after_change !~ '^(0|[1-9][0-9]{0,18})$')
    or ((from_day is not null or through_day is not null)
      and relation not in ('diary_entries', 'meal_plans', 'planned_meals', 'weight_measurements'))
    or (parent_key is not null and relation not in ('recipe_ingredients', 'shopping_items'))
    or from_day > through_day then
    raise sqlstate 'PT422' using message = 'invalid_query';
  end if;
  if (lookup is not null or after_key is not null) and (
    jsonb_typeof(key) <> 'object' or not (key ?& keys) or (key - keys) <> '{}'::jsonb
    or exists (select 1 from jsonb_each(key) item where jsonb_typeof(item.value) not in ('string', 'number'))
  ) then raise sqlstate 'PT422' using message = 'invalid_key'; end if;
  if cardinality(keys) > 0 then
    select string_agg(format('r.%I', column_name), ', ' order by ord),
      string_agg(format('k.%I', column_name), ', ' order by ord)
      into row_keys, bound_keys from unnest(keys) with ordinality as column_names(column_name, ord);
    ordering := row_keys;
  end if;
  if lookup is not null and row_keys is not null then
    predicates := predicates || format(' and row(%s) = row(%s)', row_keys, bound_keys);
  elsif after_key is not null then
    predicates := predicates || case when row_keys is null then ' and false'
      else format(' and row(%s) > row(%s)', row_keys, bound_keys) end;
  end if;
  if after_change is not null then
    predicates := predicates || ' and r.change_seq > 0 and r.change_seq > $3';
    ordering := 'r.change_seq';
  elsif lookup is null and not coalesce(include_deleted, false) then
    predicates := predicates || ' and r.deleted_at is null';
  end if;
  if from_day is not null then predicates := predicates || ' and r.day >= $5'; end if;
  if through_day is not null then predicates := predicates || ' and r.day <= $6'; end if;
  if parent_key is not null then
    predicates := predicates || case relation when 'recipe_ingredients' then ' and r.recipe_id = $7::uuid'
      else ' and r.list_key = $7' end;
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t) - ''order_number'' ||
       jsonb_build_object(''revision'', t.revision::text, ''change_seq'', t.change_seq::text)
       order by t.order_number), ''[]''::jsonb)
     from (select r.*, row_number() over (order by %1$s) as order_number
       from public.%2$I r cross join jsonb_populate_record(null::public.%2$I,$2) k
       where %3$s order by %1$s limit $4) t',
    ordering, relation, predicates
  ) into response using caller, key, after_change::bigint, page_size, from_day, through_day, parent_key;
  return response;
end;
$$;
revoke all on function public.pohudel_cloud_read(uuid,text,jsonb,jsonb,text,integer,date,date,text,boolean) from public, anon, authenticated;
grant execute on function public.pohudel_cloud_read(uuid,text,jsonb,jsonb,text,integer,date,date,text,boolean) to authenticated;

create function public.pohudel_cloud_settings(expected_owner uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'profile', public.pohudel_cloud_read(expected_owner,'nutrition_profiles',lookup => '{}') -> 0,
    'target', public.pohudel_cloud_read(expected_owner,'nutrition_targets',lookup => '{}') -> 0,
    'preferences', public.pohudel_cloud_read(expected_owner,'user_preferences',lookup => '{}') -> 0
  )
$$;
revoke all on function public.pohudel_cloud_settings(uuid) from public, anon, authenticated;
grant execute on function public.pohudel_cloud_settings(uuid) to authenticated;

create function public.pohudel_cloud_write(expected_owner uuid, operations jsonb, ingredient_guard jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  caller uuid := public.pohudel_cloud_owner(expected_owner);
  operation jsonb;
  relation text;
  action text;
  key jsonb;
  fields jsonb;
  keys text[];
  accepted text[];
  catalog_columns text[];
  column_names text;
  field_references text;
  key_predicate text;
  expected_revision bigint;
  current_row jsonb;
  persisted jsonb;
  results jsonb := '[]'::jsonb;
  ingredient_revisions jsonb;
begin
  if operations is null or jsonb_typeof(operations) <> 'array'
    or jsonb_array_length(operations) not between 1 and 100 then
    raise sqlstate 'PT422' using message = 'invalid_batch';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pohudel:' || caller::text, 0));
  if ingredient_guard is not null then
    select coalesce(jsonb_object_agg(position, revision::text), '{}'::jsonb)
      into ingredient_revisions from public.recipe_ingredients
      where owner_id = caller and recipe_id = (ingredient_guard ->> 'id')::uuid;
    if ingredient_revisions is distinct from ingredient_guard -> 'revisions' then
      raise sqlstate 'PT409' using message = 'ingredient_collection_changed';
    end if;
  end if;
  for operation in select value from jsonb_array_elements(operations) loop
    relation := operation ->> 'table';
    action := operation ->> 'action';
    key := coalesce(operation -> 'key', '{}'::jsonb);
    fields := coalesce(operation -> 'fields', '{}'::jsonb);
    expected_revision := (operation ->> 'expected')::bigint;
    keys := public.pohudel_cloud_keys(relation);
    if keys is null or action is null or action not in ('create', 'update', 'remove', 'restore')
      or jsonb_typeof(fields) <> 'object' or jsonb_typeof(key) <> 'object'
      or not (key ?& keys) or (key - keys) <> '{}'::jsonb
      or exists (select 1 from jsonb_each(key) item where jsonb_typeof(item.value) not in ('string', 'number'))
      or (action <> 'create' and (expected_revision is null or expected_revision <= 0))
      or (action = 'remove' and fields <> '{}'::jsonb) then
      raise sqlstate 'PT422' using message = 'invalid_operation';
    end if;
    select coalesce(array_agg(attname::text), '{}'::text[]) into catalog_columns
      from pg_attribute
      where attrelid = to_regclass(format('public.%I', relation)) and attnum > 0 and not attisdropped;
    select coalesce(array_agg(column_name), '{}'::text[]) into accepted
      from unnest(catalog_columns) column_name
      where not (column_name = any(keys || array['owner_id','revision','deleted_at','created_at','updated_at','change_seq']));
    if (fields - accepted) <> '{}'::jsonb then
      raise sqlstate 'PT422' using message = 'immutable_or_unknown_field';
    end if;
    select coalesce(string_agg(format(' and r.%1$I = p.%1$I', column_name), ''), '') into key_predicate
      from unnest(keys) column_name;

    if action = 'create' then
      select string_agg(format('%I', name), ', ' order by name),
        string_agg(format('p.%I', name), ', ' order by name)
        into column_names, field_references from jsonb_object_keys(key || fields) name;
      execute format(
        'insert into public.%1$I as r (owner_id%2$s) select $1%3$s
         from jsonb_populate_record(null::public.%1$I,$2) p
         returning to_jsonb(r) || jsonb_build_object(''revision'',r.revision::text,''change_seq'',r.change_seq::text)',
        relation, coalesce(', ' || column_names, ''), coalesce(', ' || field_references, '')
      ) into persisted using caller, key || fields;
    else
      execute format(
        'select jsonb_build_object(''revision'',r.revision::text,''deleted'',r.deleted_at is not null)
         from public.%1$I r cross join jsonb_populate_record(null::public.%1$I,$2) p
         where r.owner_id = $1 %2$s for update of r', relation, key_predicate
      ) into current_row using caller, key;
      if current_row is null then raise sqlstate 'PT404' using message = 'record_not_found'; end if;
      if (current_row ->> 'revision')::bigint <> expected_revision then
        raise sqlstate 'PT409' using message = 'revision_conflict', detail = current_row ->> 'revision';
      end if;
      if (current_row ->> 'deleted')::boolean <> (action = 'restore') then
        if action = 'restore' then raise sqlstate 'PT409' using message = 'record_is_active'; end if;
        raise sqlstate 'PT410' using message = 'record_deleted';
      end if;
      select string_agg(format('%1$I = p.%1$I', name), ', ' order by name)
        into field_references from jsonb_object_keys(fields) name;
      execute format(
        'update public.%1$I r set deleted_at = %2$s%3$s
         from jsonb_populate_record(null::public.%1$I,$2) p where r.owner_id = $1 %4$s
         returning to_jsonb(r) || jsonb_build_object(''revision'',r.revision::text,''change_seq'',r.change_seq::text)',
        relation, case when action = 'remove' then 'statement_timestamp()' else 'null' end,
        coalesce(', ' || field_references, ''), key_predicate
      ) into persisted using caller, key || fields;
    end if;
    if persisted is null then raise sqlstate 'PT403' using message = 'write_denied'; end if;
    results := results || jsonb_build_array(persisted);
  end loop;
  return results;
end;
$$;
revoke all on function public.pohudel_cloud_write(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.pohudel_cloud_write(uuid,jsonb,jsonb) to authenticated;

-- Logical children disappear with their parent while independent snapshots are kept.
create function public.pohudel_cloud_dependents() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.deleted_at is not null or new.deleted_at is null then return new; end if;
  case tg_table_name
    when 'nutrition_profiles' then
      update public.nutrition_targets set deleted_at = new.deleted_at
        where owner_id = new.owner_id and deleted_at is null;
    when 'recipes' then
      update public.recipe_ingredients set deleted_at = new.deleted_at
        where owner_id = new.owner_id and recipe_id = new.id and deleted_at is null;
      update public.recipe_favorites set deleted_at = new.deleted_at
        where owner_id = new.owner_id and recipe_id = new.id and deleted_at is null;
    when 'meal_plans' then
      update public.planned_meals set deleted_at = new.deleted_at
        where owner_id = new.owner_id and day = new.day and deleted_at is null;
    when 'shopping_lists' then
      update public.shopping_items set deleted_at = new.deleted_at
        where owner_id = new.owner_id and list_key = new.list_key and deleted_at is null;
  end case;
  return new;
end;
$$;
revoke all on function public.pohudel_cloud_dependents() from public, anon, authenticated;

create trigger cloud_dependents after update of deleted_at on public.nutrition_profiles
for each row execute function public.pohudel_cloud_dependents();
create trigger cloud_dependents after update of deleted_at on public.recipes
for each row execute function public.pohudel_cloud_dependents();
create trigger cloud_dependents after update of deleted_at on public.meal_plans
for each row execute function public.pohudel_cloud_dependents();
create trigger cloud_dependents after update of deleted_at on public.shopping_lists
for each row execute function public.pohudel_cloud_dependents();

create function public.pohudel_cloud_active_parent() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare active boolean;
  starter_keys text[] := array[
    'starter-banana-oats','starter-berry-yogurt','starter-fruit-cottage','starter-vegetable-eggs',
    'starter-oat-pancakes','starter-chicken-rice','starter-turkey-buckwheat','starter-tuna-pasta',
    'starter-lentil-soup','starter-chicken-wrap','starter-salmon-potato','starter-beef-quinoa',
    'starter-omelet-salad','starter-chicken-tray','starter-tofu-rice','starter-apple-peanut',
    'starter-yogurt-snack','starter-yogurt-smoothie','starter-cottage-snack','starter-mixed-nuts'
  ];
begin
  if new.deleted_at is not null then return new; end if;
  case tg_table_name
    when 'nutrition_targets' then
      select exists(select 1 from public.nutrition_profiles
        where owner_id = new.owner_id and deleted_at is null) into active;
    when 'recipe_ingredients', 'recipe_favorites' then
      if tg_table_name = 'recipe_favorites' and new.recipe_id is null then
        if new.recipe_key = any(starter_keys) then return new; end if;
        raise foreign_key_violation using message = 'unknown_starter_recipe';
      end if;
      select exists(select 1 from public.recipes
        where owner_id = new.owner_id and id = new.recipe_id and deleted_at is null) into active;
    when 'planned_meals' then
      select exists(select 1 from public.meal_plans
        where owner_id = new.owner_id and day = new.day and deleted_at is null) into active;
      if tg_op = 'UPDATE' and new.recipe_key = old.recipe_key and
        (new.recipe_id is null or new.recipe_id = old.recipe_id) and active then return new; end if;
      if new.recipe_id is null then
        active := active and new.recipe_key = any(starter_keys);
      else
        active := active and exists(select 1 from public.recipes
          where owner_id = new.owner_id and id = new.recipe_id and deleted_at is null);
      end if;
    when 'shopping_items' then
      select exists(select 1 from public.shopping_lists
        where owner_id = new.owner_id and list_key = new.list_key and deleted_at is null) into active;
  end case;
  if not active then raise foreign_key_violation using message = 'active_parent_required'; end if;
  return new;
end;
$$;
revoke all on function public.pohudel_cloud_active_parent() from public, anon, authenticated;
do $$
declare relation text;
begin
  foreach relation in array array[
    'nutrition_targets', 'recipe_ingredients', 'recipe_favorites', 'planned_meals', 'shopping_items'
  ] loop
    -- Alphabetical trigger order takes the account lock before checking the parent.
    execute format('create trigger cloud_active_parent before insert or update on public.%I
      for each row execute function public.pohudel_cloud_active_parent()', relation);
  end loop;
end;
$$;

create function public.pohudel_log_planned_meal(
  expected_owner uuid, planned_id uuid, expected_revision text, diary_id uuid,
  snapshot jsonb, grams public.pohudel_positive
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  caller uuid := public.pohudel_cloud_owner(expected_owner);
  planned public.planned_meals;
  existing public.diary_entries;
begin
  perform pg_advisory_xact_lock(hashtextextended('pohudel:' || caller::text, 0));
  select * into existing from public.diary_entries
    where owner_id = caller and plan_entry_id = planned_id and deleted_at is null;
  if found then
    return to_jsonb(existing) || jsonb_build_object('revision',existing.revision::text,'change_seq',existing.change_seq::text);
  end if;
  select * into planned from public.planned_meals where owner_id = caller and id = planned_id;
  if not found then raise sqlstate 'PT404' using message = 'record_not_found'; end if;
  if planned.deleted_at is not null then raise sqlstate 'PT410' using message = 'record_deleted'; end if;
  if planned.revision::text is distinct from expected_revision then
    raise sqlstate 'PT409' using message = 'revision_conflict', detail = planned.revision::text;
  end if;
  if jsonb_typeof(snapshot) is distinct from 'object'
    or grams is null or diary_id is null then
    raise sqlstate 'PT422' using message = 'invalid_diary_entry';
  end if;
  insert into public.diary_entries(owner_id,id,day,slot,portion_grams,food_snapshot,plan_entry_id,linked_plan_id)
    values (caller,diary_id,planned.day,planned.slot,grams,snapshot,planned_id,planned_id)
    returning * into existing;
  return to_jsonb(existing) || jsonb_build_object('revision',existing.revision::text,'change_seq',existing.change_seq::text);
end;
$$;
revoke all on function public.pohudel_log_planned_meal(uuid,uuid,text,uuid,jsonb,public.pohudel_positive) from public, anon, authenticated;
grant execute on function public.pohudel_log_planned_meal(uuid,uuid,text,uuid,jsonb,public.pohudel_positive) to authenticated;

create function public.pohudel_cloud_logged_meals(expected_owner uuid, planned_ids uuid[]) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare caller uuid := public.pohudel_cloud_owner(expected_owner);
begin
  if planned_ids is null or cardinality(planned_ids) > 100 then
    raise sqlstate 'PT422' using message = 'invalid_query';
  end if;
  return (select coalesce(jsonb_agg(plan_entry_id order by plan_entry_id), '[]'::jsonb)
    from public.diary_entries
    where owner_id = caller and plan_entry_id = any(planned_ids) and deleted_at is null);
end;
$$;
revoke all on function public.pohudel_cloud_logged_meals(uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.pohudel_cloud_logged_meals(uuid,uuid[]) to authenticated;

commit;

