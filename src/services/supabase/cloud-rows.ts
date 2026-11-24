import type {
  Json,
  Tables,
  TablesInsert,
  TablesUpdate,
} from './database.types.ts'

export const cloudKeys = {
  nutrition_profiles: [],
  nutrition_targets: [],
  user_preferences: [],
  planner_preferences: [],
  weight_measurements: ['day'],
  meal_plans: ['day'],
  recipes: ['id'],
  food_records: ['id'],
  diary_entries: ['id'],
  planned_meals: ['id'],
  shopping_items: ['id'],
  shopping_lists: ['list_key'],
  recipe_favorites: ['recipe_key'],
  recipe_ingredients: ['recipe_id', 'position'],
} as const satisfies Record<
  keyof import('./database.types.ts').Database['public']['Tables'],
  readonly string[]
>

export type CloudTable = keyof typeof cloudKeys
type KeyFields<T extends CloudTable> = Extract<
  (typeof cloudKeys)[T][number],
  keyof Tables<T>
>
type Managed =
  | 'owner_id'
  | 'revision'
  | 'created_at'
  | 'updated_at'
  | 'deleted_at'
  | 'change_seq'
export type CloudKey<T extends CloudTable> = Pick<Tables<T>, KeyFields<T>> &
  Record<string, Json | undefined>
export type CloudCreate<T extends CloudTable> = Omit<
  TablesInsert<T>,
  Managed | KeyFields<T>
>
export type CloudPatch<T extends CloudTable> = Omit<
  TablesUpdate<T>,
  Managed | KeyFields<T>
>
export type CloudRow<T extends CloudTable> = Omit<
  Tables<T>,
  'revision' | 'change_seq'
> & {
  revision: string
  change_seq: string
}

type Validator = (value: unknown) => boolean
export function jsonObject(value: unknown): value is Record<string, Json> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
const jsonArray = Array.isArray
const numeric = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value)
const text = (value: unknown) => typeof value === 'string'
const bool = (value: unknown) => typeof value === 'boolean'
const timestamp = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
const nullable =
  (validate: Validator): Validator =>
  (value) =>
    value === null || validate(value)
const listOf =
  (validate: Validator): Validator =>
  (value) =>
    Array.isArray(value) && value.every(validate)
const slot = (value: unknown) =>
  ['breakfast', 'lunch', 'dinner', 'snacks'].some((item) => item === value)
const unit = (value: unknown) =>
  ['g', 'kg', 'ml', 'l', 'piece', 'tsp', 'tbsp', 'none'].some(
    (item) => item === value,
  )
export function day(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value < '0001-01-01'
  )
    return false
  const calendar = new Date(value + 'T00:00:00Z')
  return (
    Number.isFinite(calendar.valueOf()) &&
    calendar.toISOString().slice(0, 10) === value
  )
}
export function counter(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?:0|[1-9][0-9]{0,18})$/.test(value) &&
    (value.length < 19 || value <= '9223372036854775807')
  )
}

const columns = {
  diary_entries: {
    copied_from: nullable(text),
    day: day,
    food_id: nullable(text),
    food_snapshot: jsonObject,
    id: text,
    linked_plan_id: nullable(text),
    plan_entry_id: nullable(text),
    portion_grams: numeric,
    slot: slot,
  },
  food_records: {
    calories_per_100g: numeric,
    carbohydrate_grams_per_100g: numeric,
    fat_grams_per_100g: numeric,
    favorite: bool,
    id: text,
    last_used_at: nullable(timestamp),
    localized_name: nullable(jsonObject),
    name: text,
    protein_grams_per_100g: numeric,
    signature: nullable(text),
    source: text,
  },
  meal_plans: {
    day: day,
  },
  nutrition_profiles: {
    activity: text,
    age: numeric,
    goal: text,
    height_cm: numeric,
    sex: text,
    target_preference: text,
    weekly_rate_kg: numeric,
    weight_kg: numeric,
  },
  nutrition_targets: {
    bmr: nullable(numeric),
    calories: nullable(numeric),
    carbohydrate_grams: nullable(numeric),
    fat_grams: nullable(numeric),
    kind: text,
    protein_grams: nullable(numeric),
    rate_limited: nullable(bool),
    reason: nullable(text),
    tdee: nullable(numeric),
  },
  planned_meals: {
    day: day,
    id: text,
    locked: bool,
    recipe_id: nullable(text),
    recipe_key: text,
    recipe_snapshot: jsonObject,
    servings: numeric,
    slot: slot,
  },
  planner_preferences: {
    difficulty: text,
    excluded: listOf(text),
    preferred: listOf(text),
    slots: listOf(slot),
    variety: text,
  },
  recipe_favorites: {
    recipe_id: nullable(text),
    recipe_key: text,
  },
  recipe_ingredients: {
    amount: numeric,
    name: jsonObject,
    position: numeric,
    recipe_id: text,
    unit: unit,
  },
  recipes: {
    calories_per_serving: numeric,
    carbohydrate_grams_per_serving: numeric,
    catalog_photo_id: nullable(text),
    client_created_at: nullable(timestamp),
    description: jsonObject,
    difficulty: nullable(text),
    fat_grams_per_serving: numeric,
    grams_per_serving: numeric,
    id: text,
    minutes: nullable(numeric),
    name: jsonObject,
    notes: jsonObject,
    private_photo_path: nullable(text),
    protein_grams_per_serving: numeric,
    servings: numeric,
    slots: listOf(slot),
    steps: jsonArray,
    tags: listOf(text),
  },
  shopping_items: {
    amount: numeric,
    checked: bool,
    id: text,
    list_key: text,
    name: jsonObject,
    unit: unit,
  },
  shopping_lists: {
    list_key: text,
  },
  user_preferences: {
    goal_configuration: nullable(jsonObject),
    language: nullable(text),
  },
  weight_measurements: {
    day: day,
    note: nullable(text),
    weight_kg: numeric,
  },
} satisfies {
  [T in CloudTable]: Record<Exclude<keyof Tables<T>, Managed>, Validator>
}

export function isCloudRow<T extends CloudTable>(
  table: T,
  value: unknown,
  owner: string,
): value is CloudRow<T> {
  return (
    jsonObject(value) &&
    value.owner_id === owner &&
    timestamp(value.created_at) &&
    timestamp(value.updated_at) &&
    nullable(timestamp)(value.deleted_at) &&
    counter(value.revision) &&
    value.revision !== '0' &&
    counter(value.change_seq) &&
    Object.entries(columns[table]).every(([name, validate]) =>
      validate(value[name]),
    )
  )
}

export function keyOf<T extends CloudTable>(
  table: T,
  row: CloudRow<T>,
): CloudKey<T> {
  // The column list is constrained to this table's primary keys. Values have already been validated.
  return Object.fromEntries(
    cloudKeys[table].map((key) => [key, Reflect.get(row, key)]),
  ) as CloudKey<T>
}
