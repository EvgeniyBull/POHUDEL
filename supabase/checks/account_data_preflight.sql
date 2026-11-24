-- Read-only checks for the destination database before applying POHUDEL migrations.
with intended_objects (kind, name) as (
  values
    ('relation', 'nutrition_profiles'),
    ('relation', 'nutrition_targets'),
    ('relation', 'user_preferences'),
    ('relation', 'weight_measurements'),
    ('relation', 'food_records'),
    ('relation', 'recipes'),
    ('relation', 'recipe_ingredients'),
    ('relation', 'recipe_favorites'),
    ('relation', 'meal_plans'),
    ('relation', 'planned_meals'),
    ('relation', 'diary_entries'),
    ('relation', 'planner_preferences'),
    ('relation', 'shopping_lists'),
    ('relation', 'shopping_items'),
    ('relation', 'active_diary_plan_link'),
    ('relation', 'active_diary_copy'),
    ('relation', 'diary_day_slot'),
    ('relation', 'planned_day_slot'),
    ('relation', 'planned_recipe'),
    ('relation', 'favorites_recipe'),
    ('relation', 'diary_food'),
    ('relation', 'diary_linked_plan'),
    ('relation', 'shopping_owner_list'),
    ('type', 'pohudel_amount'),
    ('type', 'pohudel_positive'),
    ('type', 'pohudel_meal_slot'),
    ('type', 'pohudel_ingredient_unit'),
    ('function', 'pohudel_revision')
),
existing_objects as (
  select kind, name
  from intended_objects
  where case kind
    when 'relation' then to_regclass(format('public.%I', name)) is not null
    when 'type' then to_regtype(format('public.%I', name)) is not null
    when 'function' then to_regprocedure(format('public.%I()', name)) is not null
  end
)
select current_setting('server_version_num')::integer >= 150000 as supports_required_postgres,
  coalesce(jsonb_agg(to_jsonb(existing_objects) order by kind, name), '[]'::jsonb) as existing_objects
from existing_objects;
