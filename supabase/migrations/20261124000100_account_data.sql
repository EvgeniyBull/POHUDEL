-- Phase 5 schema. No browser data repository writes to these tables yet.
begin;

create domain public.pohudel_amount as numeric check (value >= 0 and value < 1000000000);
create domain public.pohudel_positive as numeric check (value > 0 and value < 1000000000);
create type public.pohudel_meal_slot as enum ('breakfast', 'lunch', 'dinner', 'snacks');
create type public.pohudel_ingredient_unit as enum ('g', 'kg', 'ml', 'l', 'piece', 'tsp', 'tbsp', 'none');

create table public.nutrition_profiles (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  sex text not null check (sex in ('male', 'female')),
  age integer not null check (age between 1 and 130),
  height_cm public.pohudel_positive not null,
  weight_kg public.pohudel_positive not null,
  activity text not null check (activity in ('sedentary', 'light', 'moderate', 'very', 'extreme')),
  goal text not null check (goal in ('weight-loss', 'maintenance', 'weight-gain')),
  weekly_rate_kg numeric not null check (weekly_rate_kg in (0, 0.1, 0.25, 0.5)),
  target_preference text not null check (target_preference in ('standard', 'tracking-only')),
  primary key (owner_id)
);

create table public.nutrition_targets (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  kind text not null check (kind in ('calculated', 'tracking-only')),
  reason text check (reason in ('age', 'preference', 'low-weight', 'energy')),
  calories public.pohudel_amount,
  protein_grams public.pohudel_amount,
  fat_grams public.pohudel_amount,
  carbohydrate_grams public.pohudel_amount,
  bmr public.pohudel_positive,
  tdee public.pohudel_positive,
  rate_limited boolean,
  primary key (owner_id),
  foreign key (owner_id) references public.nutrition_profiles(owner_id) on delete cascade,
  check (
    (kind = 'calculated' and reason is null and calories is not null and protein_grams is not null
      and fat_grams is not null and carbohydrate_grams is not null and bmr is not null and tdee is not null
      and rate_limited is not null)
    or (kind = 'tracking-only' and reason is not null and calories is null and protein_grams is null
      and fat_grams is null and carbohydrate_grams is null and bmr is null and tdee is null
      and rate_limited is null)
  )
);

create table public.user_preferences (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  language text not null check (language in ('en', 'ru')),
  primary key (owner_id)
);

create table public.weight_measurements (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  day date not null,
  weight_kg public.pohudel_positive not null,
  note text,
  primary key (owner_id, day)
);

create table public.food_records (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  id text not null check (char_length(id) between 1 and 150),
  name text not null,
  localized_name jsonb check (jsonb_typeof(localized_name) = 'object'),
  source text not null check (source in ('usda', 'custom', 'recipe')),
  calories_per_100g public.pohudel_amount not null,
  protein_grams_per_100g public.pohudel_amount not null,
  fat_grams_per_100g public.pohudel_amount not null,
  carbohydrate_grams_per_100g public.pohudel_amount not null,
  signature text,
  favorite boolean not null default false,
  last_used_at timestamptz,
  primary key (owner_id, id),
  unique (owner_id, signature)
);

create table public.recipes (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  id uuid not null,
  name jsonb not null check (jsonb_typeof(name) = 'object'),
  description jsonb not null check (jsonb_typeof(description) = 'object'),
  slots public.pohudel_meal_slot[] not null check (cardinality(slots) > 0),
  steps jsonb not null check (jsonb_typeof(steps) = 'array'),
  servings public.pohudel_positive not null,
  grams_per_serving public.pohudel_positive not null,
  calories_per_serving public.pohudel_amount not null,
  protein_grams_per_serving public.pohudel_amount not null,
  fat_grams_per_serving public.pohudel_amount not null,
  carbohydrate_grams_per_serving public.pohudel_amount not null,
  minutes integer check (minutes > 0),
  difficulty text check (difficulty in ('easy', 'medium', 'hard')),
  tags text[] not null default '{}',
  notes jsonb not null default '{}' check (jsonb_typeof(notes) = 'object'),
  catalog_photo_id text check (catalog_photo_id ~ '^starter-[a-z-]+$'),
  private_photo_path text check (
    private_photo_path ~ ('^' || owner_id::text || '/[A-Za-z0-9_-]+[.](jpg|png|webp)$')
  ),
  client_created_at timestamptz,
  primary key (owner_id, id),
  check (num_nonnulls(catalog_photo_id, private_photo_path) <= 1)
);

create table public.recipe_ingredients (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  recipe_id uuid not null,
  position integer not null check (position >= 0),
  name jsonb not null check (jsonb_typeof(name) = 'object'),
  amount public.pohudel_positive not null,
  unit public.pohudel_ingredient_unit not null,
  primary key (owner_id, recipe_id, position),
  foreign key (owner_id, recipe_id) references public.recipes(owner_id, id) on delete cascade
);

create table public.recipe_favorites (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  recipe_key text not null,
  recipe_id uuid,
  primary key (owner_id, recipe_key),
  foreign key (owner_id, recipe_id) references public.recipes(owner_id, id) on delete cascade,
  check ((recipe_id is null and recipe_key ~ '^starter-[a-z-]+$')
    or (recipe_id is not null and recipe_key = recipe_id::text))
);

create table public.meal_plans (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  day date not null,
  primary key (owner_id, day)
);

create table public.planned_meals (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  id uuid not null,
  day date not null,
  slot public.pohudel_meal_slot not null,
  recipe_key text not null,
  recipe_id uuid,
  recipe_snapshot jsonb not null check (jsonb_typeof(recipe_snapshot) = 'object'),
  servings public.pohudel_positive not null,
  locked boolean not null default false,
  primary key (owner_id, id),
  foreign key (owner_id, day) references public.meal_plans(owner_id, day) on delete cascade,
  foreign key (owner_id, recipe_id) references public.recipes(owner_id, id) on delete set null (recipe_id),
  check (recipe_id is null or recipe_key = recipe_id::text)
);

create table public.diary_entries (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  id uuid not null,
  day date not null,
  slot public.pohudel_meal_slot not null,
  food_id text,
  food_snapshot jsonb not null check (jsonb_typeof(food_snapshot) = 'object'),
  portion_grams public.pohudel_positive not null,
  copied_from uuid,
  plan_entry_id uuid,
  linked_plan_id uuid,
  primary key (owner_id, id),
  foreign key (owner_id, food_id) references public.food_records(owner_id, id) on delete set null (food_id),
  foreign key (owner_id, linked_plan_id) references public.planned_meals(owner_id, id) on delete set null (linked_plan_id),
  check (linked_plan_id is null or (plan_entry_id is not null and linked_plan_id = plan_entry_id))
);

create table public.planner_preferences (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  slots public.pohudel_meal_slot[] not null check (cardinality(slots) > 0),
  excluded text[] not null default '{}',
  preferred text[] not null default '{}',
  difficulty text not null check (difficulty in ('any', 'easy', 'medium', 'hard')),
  variety text not null check (variety in ('balanced', 'high')),
  primary key (owner_id)
);

create table public.shopping_lists (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  list_key text not null default 'local' check (char_length(list_key) between 1 and 150),
  primary key (owner_id, list_key)
);

create table public.shopping_items (
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  id uuid not null,
  list_key text not null default 'local',
  name jsonb not null check (jsonb_typeof(name) = 'object'),
  amount public.pohudel_positive not null,
  unit public.pohudel_ingredient_unit not null,
  checked boolean not null default false,
  primary key (owner_id, id),
  foreign key (owner_id, list_key) references public.shopping_lists(owner_id, list_key) on delete cascade
);

-- Preserve diary snapshots and their stable plan IDs after the associated plan is removed.
create unique index active_diary_plan_link on public.diary_entries(owner_id, plan_entry_id)
where plan_entry_id is not null and deleted_at is null;
create unique index active_diary_copy on public.diary_entries(owner_id, day, slot, copied_from)
where copied_from is not null and deleted_at is null;
create index diary_day_slot on public.diary_entries(owner_id, day, slot);
create index planned_day_slot on public.planned_meals(owner_id, day, slot);
create index planned_recipe on public.planned_meals(owner_id, recipe_id) where recipe_id is not null;
create index favorites_recipe on public.recipe_favorites(owner_id, recipe_id) where recipe_id is not null;
create index diary_food on public.diary_entries(owner_id, food_id) where food_id is not null;
create index diary_linked_plan on public.diary_entries(owner_id, linked_plan_id) where linked_plan_id is not null;
create index shopping_owner_list on public.shopping_items(owner_id, list_key);

-- Revisions and write timestamps are server-owned. The Phase 6 writer must use a
-- conditional update and an account-ordered change feed, never a wall-clock cursor.
create function public.pohudel_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := statement_timestamp();
  if tg_op = 'INSERT' then
    new.created_at := new.updated_at;
    new.revision := 1;
    if new.deleted_at is not null then new.deleted_at := new.updated_at; end if;
  else
    new.created_at := old.created_at;
    new.revision := old.revision + 1;
    if new.deleted_at is not null then
      new.deleted_at := coalesce(old.deleted_at, new.updated_at);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.pohudel_revision() from public;

do $$
declare
  relation text;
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
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on table public.%I from public, anon, authenticated', relation);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', relation);
    execute format('create policy own_select on public.%I for select to authenticated using ((select auth.uid()) = owner_id)', relation);
    execute format('create policy own_insert on public.%I for insert to authenticated with check ((select auth.uid()) = owner_id)', relation);
    execute format('create policy own_update on public.%I for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id)', relation);
    execute format('create policy own_delete on public.%I for delete to authenticated using ((select auth.uid()) = owner_id)', relation);
    execute format('create trigger set_revision before insert or update on public.%I for each row execute function public.pohudel_revision()', relation);
  end loop;
end;
$$;

commit;
