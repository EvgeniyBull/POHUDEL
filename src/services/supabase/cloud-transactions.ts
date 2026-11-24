import type { ProfileSettings } from '../../types/nutrition.ts'
import type { PlanEntry, Recipe, ShoppingItem } from '../../types/planner.ts'
import { assertDiaryDay } from '../../utils/local-date.ts'
import { assertPortion } from '../nutrition/food.ts'
import { goalMode, selectedPlan } from '../nutrition/goal-targets.ts'
import {
  assertPlanDay,
  assertServings,
  scaledNutrients,
  textFor,
} from '../planner/planning.ts'
import { CloudError } from './cloud-errors.ts'
import {
  foodSnapshot,
  goalFields,
  ingredientFields,
  plannedFields,
  profileFields,
  readGoalConfiguration,
  recipeFields,
  shoppingFields,
  targetFields,
} from './cloud-mappers.ts'
import { mapProfileRow, mapTargetRow } from './cloud-profile.ts'
import type {
  AccountCloudRepository,
  CloudMutation,
} from './cloud-repository.ts'
import type { CloudRow } from './cloud-rows.ts'

type Version = { revision: string; deleted_at: string | null } | null
type SettingsRecords = Awaited<
  ReturnType<AccountCloudRepository['readSettings']>
>

function writeVersion(version: Version) {
  return version
    ? {
        action:
          version.deleted_at === null
            ? ('update' as const)
            : ('restore' as const),
        expected: version.revision,
      }
    : { action: 'create' as const }
}

export function mapSettings(records: SettingsRecords): ProfileSettings | null {
  const { profile, target, preferences } = records
  const goals =
    preferences?.deleted_at === null && preferences.goal_configuration !== null
      ? readGoalConfiguration(preferences.goal_configuration)
      : undefined
  if (profile?.deleted_at === null && target?.deleted_at === null) {
    return {
      profile: mapProfileRow(profile),
      plan: mapTargetRow(target),
      ...(goals ? { goals } : {}),
    }
  }
  if (goals && goals.mode !== 'automatic') {
    return {
      profile: profile?.deleted_at === null ? mapProfileRow(profile) : null,
      goals,
      plan: selectedPlan(null, { mode: goals.mode, custom: goals.custom }),
    }
  }
  if (profile?.deleted_at === null || goals?.mode === 'automatic')
    throw new CloudError('invalid-response')
  return null
}

export function cloudTransactions(repository: AccountCloudRepository) {
  return {
    async saveSettings(
      settings: ProfileSettings,
      current: SettingsRecords,
      signal?: AbortSignal,
    ) {
      const mode =
        !settings.goals &&
        settings.plan.kind === 'tracking-only' &&
        settings.plan.reason !== 'none'
          ? 'automatic'
          : goalMode(settings)
      if (
        !settings.profile &&
        (mode === 'automatic' || current.profile?.deleted_at === null)
      )
        throw new CloudError('validation')
      if (
        (mode === 'custom' && settings.plan.kind !== 'custom') ||
        (mode === 'none' &&
          (settings.plan.kind !== 'tracking-only' ||
            settings.plan.reason !== 'none')) ||
        (mode === 'automatic' &&
          (settings.plan.kind === 'custom' ||
            (settings.plan.kind === 'tracking-only' &&
              settings.plan.reason === 'none')))
      )
        throw new CloudError('validation')
      const goals = {
        mode,
        history: settings.goals?.history ?? [],
        custom:
          settings.plan.kind === 'custom'
            ? settings.plan.nutrients
            : settings.goals?.custom,
      }
      const operations: CloudMutation[] = []
      if (settings.profile) {
        operations.push(
          {
            table: 'nutrition_profiles',
            key: {},
            fields: profileFields(settings.profile),
            ...writeVersion(current.profile),
          },
          {
            table: 'nutrition_targets',
            key: {},
            fields: targetFields(settings.plan),
            ...writeVersion(current.target),
          },
        )
      }
      operations.push({
        table: 'user_preferences',
        key: {},
        fields: goalFields(goals),
        ...writeVersion(current.preferences),
      })
      return repository.batch(operations, signal)
    },

    async saveRecipe(
      recipe: Recipe,
      current: {
        recipe: Version
        ingredients: CloudRow<'recipe_ingredients'>[]
        favorite: Version
      },
      signal?: AbortSignal,
    ) {
      const operations: CloudMutation[] = [
        {
          table: 'recipes',
          key: { id: recipe.id },
          fields: recipeFields(recipe),
          ...writeVersion(current.recipe),
        },
      ]
      if (
        current.ingredients.some(
          (item) =>
            item.recipe_id !== recipe.id || item.owner_id !== repository.owner,
        )
      )
        throw new CloudError('validation')
      const byPosition = new Map(
        current.ingredients.map((item) => [item.position, item]),
      )
      recipe.ingredients.forEach((item, position) => {
        operations.push({
          table: 'recipe_ingredients',
          key: { recipe_id: recipe.id, position },
          fields: ingredientFields(item),
          ...writeVersion(byPosition.get(position) ?? null),
        })
      })
      for (const item of current.ingredients) {
        if (
          item.deleted_at === null &&
          item.position >= recipe.ingredients.length
        )
          operations.push({
            table: 'recipe_ingredients',
            key: { recipe_id: recipe.id, position: item.position },
            action: 'remove',
            expected: item.revision,
          })
      }
      if (recipe.favorite && current.favorite?.deleted_at !== null) {
        operations.push({
          table: 'recipe_favorites',
          key: { recipe_key: recipe.id },
          fields: { recipe_id: recipe.id },
          ...writeVersion(current.favorite),
        })
      } else if (!recipe.favorite && current.favorite?.deleted_at === null) {
        operations.push({
          table: 'recipe_favorites',
          key: { recipe_key: recipe.id },
          action: 'remove',
          expected: current.favorite.revision,
        })
      }
      return repository.batch(operations, signal, {
        id: recipe.id,
        revisions: Object.fromEntries(
          current.ingredients.map(({ position, revision }) => [
            position,
            revision,
          ]),
        ),
      })
    },

    async savePlan(
      selectedDay: string,
      current: Version,
      writes: { entry: PlanEntry; current: Version }[],
      signal?: AbortSignal,
    ) {
      assertPlanDay(selectedDay)
      if (writes.some(({ entry }) => entry.day !== selectedDay))
        throw new CloudError('validation')
      const operations: CloudMutation[] = [
        {
          table: 'meal_plans',
          key: { day: selectedDay },
          fields: {},
          ...writeVersion(current),
        },
      ]
      for (const { entry, current: meal } of writes) {
        operations.push({
          table: 'planned_meals',
          key: { id: entry.id },
          fields: plannedFields(entry),
          ...writeVersion(meal),
        })
      }
      return repository.batch(operations, signal)
    },

    copyPlan(
      destination: string,
      current: Version,
      meals: { source: PlanEntry; destinationId: string }[],
      signal?: AbortSignal,
    ) {
      return this.savePlan(
        destination,
        current,
        meals.map(({ source, destinationId }) => ({
          entry: {
            ...source,
            id: destinationId,
            day: destination,
            locked: false,
          },
          current: null,
        })),
        signal,
      )
    },

    async saveShoppingList(
      listKey: string,
      current: Version,
      items: { item: ShoppingItem; current: Version }[],
      signal?: AbortSignal,
    ) {
      const operations: CloudMutation[] = [
        {
          table: 'shopping_lists',
          key: { list_key: listKey },
          fields: {},
          ...writeVersion(current),
        },
      ]
      for (const { item, current: version } of items) {
        operations.push({
          table: 'shopping_items',
          key: { id: item.id },
          fields: shoppingFields(item, listKey),
          ...writeVersion(version),
        })
      }
      return repository.batch(operations, signal)
    },

    logPlanned(
      entry: PlanEntry,
      revision: string,
      diaryId: string,
      foodId: string,
      servings = entry.servings,
      signal?: AbortSignal,
    ) {
      assertDiaryDay(entry.day)
      assertServings(servings)
      const grams = servings * entry.recipe.gramsPerServing
      assertPortion(grams)
      const snapshot = foodSnapshot({
        id: foodId,
        name: textFor(entry.recipe.name, 'en').trim(),
        localizedName: entry.recipe.name,
        source: 'recipe',
        per100g: scaledNutrients(
          entry.recipe.perServing,
          100 / entry.recipe.gramsPerServing,
        ),
      })
      return repository.logPlanned(
        entry.id,
        revision,
        diaryId,
        snapshot,
        grams,
        signal,
      )
    },
  }
}
