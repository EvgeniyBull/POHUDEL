import type {
  DiaryEntry,
  Food,
  GoalConfiguration,
  Nutrients,
  TargetPlan,
  UserProfile,
  WeightRecord,
} from '../../types/nutrition.ts'
import { difficulties, ingredientUnits } from '../../types/planner.ts'
import type {
  Ingredient,
  LocalizedText,
  PlanEntry,
  PlannerPreferences,
  Recipe,
  ShoppingItem,
} from '../../types/planner.ts'
import { isMealSlot, assertPortion } from '../nutrition/food.ts'
import { validateCustomTargets } from '../nutrition/goal-targets.ts'
import { assertProfile, assertWeight } from '../nutrition/profile.ts'
import {
  assertIngredient,
  assertPlanDay,
  assertPreferences,
  assertRecipe,
  assertServings,
} from '../planner/planning.ts'
import { starterRecipes } from '../planner/starter-recipes.ts'
import { CloudError } from './cloud-errors.ts'
import { day, jsonObject } from './cloud-rows.ts'
import type { CloudCreate, CloudRow } from './cloud-rows.ts'
import type { Json } from './database.types.ts'

function invalid(): never {
  throw new CloudError('invalid-response')
}
function numeric(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    invalid()
  return value
}
function text(value: unknown) {
  if (typeof value !== 'string') invalid()
  return value
}
function localized(value: unknown): LocalizedText {
  if (!jsonObject(value)) invalid()
  return {
    ...(value.en === undefined ? {} : { en: text(value.en) }),
    ...(value.ru === undefined ? {} : { ru: text(value.ru) }),
  }
}
function arrayOf<T>(value: unknown, decode: (item: unknown) => T) {
  if (!Array.isArray(value)) invalid()
  return value.map(decode)
}
function nutrients(value: unknown): Nutrients {
  if (!jsonObject(value)) invalid()
  return {
    calories: numeric(value.calories),
    proteinGrams: numeric(value.proteinGrams),
    fatGrams: numeric(value.fatGrams),
    carbohydrateGrams: numeric(value.carbohydrateGrams),
  }
}
function slot(value: unknown) {
  if (typeof value !== 'string' || !isMealSlot(value)) invalid()
  return value
}
function unit(value: unknown) {
  const result = ingredientUnits.find((item) => item === value)
  if (!result) invalid()
  return result
}
function difficulty(value: unknown) {
  const result = difficulties.find((item) => item === value)
  if (!result) invalid()
  return result
}
function checked(value: unknown) {
  if (typeof value !== 'boolean') invalid()
  return value
}
function ingredient(value: unknown): Ingredient {
  if (!jsonObject(value)) invalid()
  return {
    name: localized(value.name),
    amount: numeric(value.amount),
    unit: unit(value.unit),
  }
}

export function profileFields(
  profile: UserProfile,
): CloudCreate<'nutrition_profiles'> {
  assertProfile(profile)
  return {
    sex: profile.sex,
    age: profile.age,
    height_cm: profile.heightCm,
    weight_kg: profile.weightKg,
    activity: profile.activity,
    goal: profile.goal,
    weekly_rate_kg: profile.weeklyRateKg,
    target_preference: profile.targetPreference,
  }
}

export function targetFields(
  plan: TargetPlan,
): CloudCreate<'nutrition_targets'> {
  const target = plan.kind === 'tracking-only' ? null : plan.nutrients
  if (plan.kind === 'custom') validateCustomTargets(plan.nutrients)
  return {
    kind: plan.kind,
    reason: plan.kind === 'tracking-only' ? plan.reason : null,
    calories: target?.calories ?? null,
    protein_grams: target?.proteinGrams ?? null,
    fat_grams: target?.fatGrams ?? null,
    carbohydrate_grams: target?.carbohydrateGrams ?? null,
    bmr: plan.kind === 'calculated' ? plan.bmr : null,
    tdee: plan.kind === 'calculated' ? plan.tdee : null,
    rate_limited: plan.kind === 'calculated' ? plan.rateLimited : null,
  }
}

export function readGoalConfiguration(
  value: Json | undefined,
): GoalConfiguration {
  if (!jsonObject(value)) invalid()
  const { mode, custom } = value
  if (mode !== 'automatic' && mode !== 'custom' && mode !== 'none') invalid()
  const history = arrayOf(value.history, (entry) => {
    if (!jsonObject(entry) || !day(entry.from)) invalid()
    return {
      from: entry.from,
      nutrients: entry.nutrients === null ? null : nutrients(entry.nutrients),
    }
  })
  if (
    history.some(
      (entry, index) => index > 0 && entry.from <= history[index - 1]!.from,
    )
  )
    invalid()
  const validated = custom === undefined ? undefined : nutrients(custom)
  if (mode === 'custom' && !validated) invalid()
  if (validated) validateCustomTargets(validated)
  return { mode, history, ...(validated ? { custom: validated } : {}) }
}

export function goalFields(
  goals: GoalConfiguration,
): CloudCreate<'user_preferences'> {
  const payload = {
    mode: goals.mode,
    ...(goals.custom ? { custom: { ...goals.custom } } : {}),
    history: goals.history.map((entry) => ({
      from: entry.from,
      nutrients: entry.nutrients && { ...entry.nutrients },
    })),
  }
  readGoalConfiguration(payload)
  return { goal_configuration: payload }
}

export function foodFields(
  food: Food,
  signature?: string,
): CloudCreate<'food_records'> {
  return {
    name: food.name,
    localized_name: food.localizedName ?? null,
    source: food.source,
    calories_per_100g: food.per100g.calories,
    protein_grams_per_100g: food.per100g.proteinGrams,
    fat_grams_per_100g: food.per100g.fatGrams,
    carbohydrate_grams_per_100g: food.per100g.carbohydrateGrams,
    favorite: food.favorite ?? false,
    last_used_at:
      food.lastUsedAt === undefined
        ? null
        : new Date(food.lastUsedAt).toISOString(),
    ...(signature !== undefined ? { signature } : {}),
  }
}

export function readFoodSnapshot(value: unknown): Food {
  if (!jsonObject(value)) invalid()
  const { source } = value
  if (source !== 'usda' && source !== 'custom' && source !== 'recipe') invalid()
  return {
    id: text(value.id),
    name: text(value.name),
    source,
    per100g: nutrients(value.per100g),
    ...(value.localizedName == null
      ? {}
      : { localizedName: localized(value.localizedName) }),
    ...(value.favorite === undefined
      ? {}
      : { favorite: checked(value.favorite) }),
    ...(value.lastUsedAt === undefined
      ? {}
      : { lastUsedAt: numeric(value.lastUsedAt) }),
  }
}

export function readFood(row: CloudRow<'food_records'>) {
  return {
    ...readFoodSnapshot({
      id: row.id,
      name: row.name,
      source: row.source,
      localizedName: row.localized_name,
      favorite: row.favorite,
      per100g: {
        calories: row.calories_per_100g,
        proteinGrams: row.protein_grams_per_100g,
        fatGrams: row.fat_grams_per_100g,
        carbohydrateGrams: row.carbohydrate_grams_per_100g,
      },
      ...(row.last_used_at !== null
        ? { lastUsedAt: Date.parse(row.last_used_at) }
        : {}),
    }),
    ...(row.signature !== null ? { signature: row.signature } : {}),
  }
}

export function foodSnapshot(food: Food): Json {
  return {
    id: food.id,
    name: food.name,
    source: food.source,
    per100g: { ...food.per100g },
    ...(food.localizedName ? { localizedName: food.localizedName } : {}),
  }
}

export function diaryFields(
  entry: DiaryEntry,
  links?: { foodId?: string; plannedId?: string },
): CloudCreate<'diary_entries'> {
  assertPlanDay(entry.day)
  assertPortion(entry.portionGrams)
  return {
    day: entry.day,
    slot: entry.slot,
    portion_grams: entry.portionGrams,
    food_snapshot: foodSnapshot(entry.food),
    food_id: links?.foodId ?? null,
    copied_from: entry.copiedFrom ?? null,
    plan_entry_id: entry.planEntryId ?? null,
    linked_plan_id: links?.plannedId ?? null,
  }
}

export function readDiary(row: CloudRow<'diary_entries'>): DiaryEntry {
  assertPortion(row.portion_grams)
  return {
    id: row.id,
    day: row.day,
    slot: row.slot,
    food: readFoodSnapshot(row.food_snapshot),
    portionGrams: row.portion_grams,
    ...(row.copied_from !== null ? { copiedFrom: row.copied_from } : {}),
    ...(row.plan_entry_id !== null ? { planEntryId: row.plan_entry_id } : {}),
  }
}

export function weightFields(
  weight: WeightRecord,
): CloudCreate<'weight_measurements'> {
  assertWeight(weight.weightKg)
  return { weight_kg: weight.weightKg, note: weight.note ?? null }
}

export function readWeight(row: CloudRow<'weight_measurements'>): WeightRecord {
  assertWeight(row.weight_kg)
  return {
    day: row.day,
    weightKg: row.weight_kg,
    ...(row.note !== null ? { note: row.note } : {}),
  }
}

export function recipeFields(recipe: Recipe): CloudCreate<'recipes'> {
  if (recipe.origin !== 'custom') throw new CloudError('validation')
  assertRecipe(recipe)
  return {
    name: recipe.name,
    description: recipe.description,
    slots: recipe.slots,
    steps: recipe.steps,
    servings: recipe.servings,
    grams_per_serving: recipe.gramsPerServing,
    calories_per_serving: recipe.perServing.calories,
    protein_grams_per_serving: recipe.perServing.proteinGrams,
    fat_grams_per_serving: recipe.perServing.fatGrams,
    carbohydrate_grams_per_serving: recipe.perServing.carbohydrateGrams,
    minutes: recipe.minutes ?? null,
    difficulty: recipe.difficulty ?? null,
    notes: recipe.notes,
    tags: recipe.tags,
    catalog_photo_id: recipe.photo?.kind === 'catalog' ? recipe.photo.id : null,
    client_created_at: new Date(recipe.createdAt).toISOString(),
  }
}

export function ingredientFields(
  value: Ingredient,
): CloudCreate<'recipe_ingredients'> {
  assertIngredient(value)
  return { name: value.name, amount: value.amount, unit: value.unit }
}

export function readRecipe(
  row: CloudRow<'recipes'>,
  ingredients: CloudRow<'recipe_ingredients'>[],
  favorite: boolean,
): Recipe {
  const recipe: Recipe = {
    id: row.id,
    origin: 'custom',
    favorite,
    name: localized(row.name),
    description: localized(row.description),
    slots: row.slots,
    steps: arrayOf(row.steps, localized),
    notes: localized(row.notes),
    tags: row.tags,
    ingredients: ingredients
      .filter(
        (item) =>
          item.deleted_at === null &&
          item.recipe_id === row.id &&
          item.owner_id === row.owner_id,
      )
      .sort((first, second) => first.position - second.position)
      .map(ingredient),
    servings: row.servings,
    gramsPerServing: row.grams_per_serving,
    perServing: {
      calories: row.calories_per_serving,
      proteinGrams: row.protein_grams_per_serving,
      fatGrams: row.fat_grams_per_serving,
      carbohydrateGrams: row.carbohydrate_grams_per_serving,
    },
    ...(row.minutes !== null ? { minutes: row.minutes } : {}),
    ...(row.difficulty !== null
      ? { difficulty: difficulty(row.difficulty) }
      : {}),
    ...(row.catalog_photo_id !== null
      ? { photo: { kind: 'catalog', id: row.catalog_photo_id } }
      : {}),
    createdAt: Date.parse(row.client_created_at ?? row.created_at),
    updatedAt: Date.parse(row.updated_at),
  }
  assertRecipe(recipe)
  return recipe
}

export function recipeReference(recipe: Pick<Recipe, 'id' | 'origin'>) {
  if (
    recipe.origin === 'starter' &&
    !starterRecipes.some(({ id }) => id === recipe.id)
  )
    throw new CloudError('validation')
  return {
    recipe_key: recipe.id,
    recipe_id: recipe.origin === 'custom' ? recipe.id : null,
  }
}

export function plannedFields(plan: PlanEntry): CloudCreate<'planned_meals'> {
  const { recipe } = plan
  assertPlanDay(plan.day)
  assertRecipe(recipe)
  assertServings(plan.servings)
  return {
    day: plan.day,
    slot: plan.slot,
    servings: plan.servings,
    locked: plan.locked,
    ...recipeReference(recipe),
    recipe_snapshot: {
      id: recipe.id,
      origin: recipe.origin,
      name: recipe.name,
      description: recipe.description,
      slots: recipe.slots,
      ingredients: recipe.ingredients.map((item) => ({ ...item })),
      steps: recipe.steps,
      notes: recipe.notes,
      tags: recipe.tags,
      servings: recipe.servings,
      gramsPerServing: recipe.gramsPerServing,
      perServing: { ...recipe.perServing },
      createdAt: recipe.createdAt,
      updatedAt: recipe.updatedAt,
      minutes: recipe.minutes,
      difficulty: recipe.difficulty,
      ...(recipe.photo?.kind === 'catalog'
        ? { catalogPhoto: recipe.photo.id }
        : {}),
    },
  }
}

export function readPlanned(row: CloudRow<'planned_meals'>, logged: boolean) {
  const value = row.recipe_snapshot
  if (
    !jsonObject(value) ||
    (value.origin !== 'starter' && value.origin !== 'custom') ||
    value.id !== row.recipe_key
  )
    invalid()
  const recipe: Recipe = {
    id: row.recipe_key,
    origin: value.origin,
    favorite: false,
    name: localized(value.name),
    description: localized(value.description),
    notes: localized(value.notes),
    slots: arrayOf(value.slots, slot),
    ingredients: arrayOf(value.ingredients, ingredient),
    steps: arrayOf(value.steps, localized),
    tags: arrayOf(value.tags, text),
    servings: numeric(value.servings),
    gramsPerServing: numeric(value.gramsPerServing),
    perServing: nutrients(value.perServing),
    createdAt: numeric(value.createdAt),
    updatedAt: numeric(value.updatedAt),
    ...(value.minutes != null ? { minutes: numeric(value.minutes) } : {}),
    ...(value.difficulty != null
      ? { difficulty: difficulty(value.difficulty) }
      : {}),
    ...(value.catalogPhoto != null
      ? { photo: { kind: 'catalog', id: text(value.catalogPhoto) } }
      : {}),
  }
  assertRecipe(recipe)
  assertServings(row.servings)
  return {
    id: row.id,
    day: row.day,
    slot: row.slot,
    servings: row.servings,
    locked: row.locked,
    recipe,
    logged,
  }
}

export function plannerFields(
  value: PlannerPreferences,
): CloudCreate<'planner_preferences'> {
  assertPreferences(value)
  return { ...value }
}

export function readPlanner(
  row: CloudRow<'planner_preferences'>,
): PlannerPreferences {
  if (row.variety !== 'balanced' && row.variety !== 'high') invalid()
  const value: PlannerPreferences = {
    slots: row.slots,
    excluded: row.excluded,
    preferred: row.preferred,
    variety: row.variety,
    difficulty: row.difficulty === 'any' ? 'any' : difficulty(row.difficulty),
  }
  assertPreferences(value)
  return value
}

export function shoppingFields(
  item: ShoppingItem,
  listKey: string,
): CloudCreate<'shopping_items'> {
  assertIngredient({ ...item, amount: 1 })
  if (
    !Number.isFinite(item.amount) ||
    item.amount <= 0 ||
    item.amount >= 1_000_000_000
  )
    throw new CloudError('validation')
  return {
    name: item.name,
    amount: item.amount,
    unit: item.unit,
    list_key: listKey,
    checked: item.checked,
  }
}

export function readShopping(row: CloudRow<'shopping_items'>): ShoppingItem {
  const result = ingredient(row)
  assertIngredient({ ...result, amount: 1 })
  if (result.amount <= 0 || result.amount >= 1_000_000_000) invalid()
  return { ...result, id: row.id, checked: row.checked }
}
