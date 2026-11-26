import { defaultPreferences } from '../planner/planning.ts'
import {
  hasConfiguredSettings,
  sameSyncValue,
} from '../supabase/settings-sync-version.ts'
import type { NutritionRepository } from './repository.ts'

type GuestExport = Awaited<ReturnType<NutritionRepository['exportData']>>

export function summarizeGuestData(guest: GuestExport) {
  const settings = guest.settings
  const categories = {
    profile: Number(!!settings?.profile),
    goals: Number(
      !!settings &&
        (settings.plan.kind !== 'tracking-only' ||
          !!settings.goals?.custom ||
          !!settings.goals?.history.length),
    ),
    diary: guest.diary.length,
    weights: guest.weights.length,
    foods: guest.foods.filter(
      (row) =>
        row.source !== 'usda' || row.favorite || row.lastUsedAt !== undefined,
    ).length,
    recipes: guest.recipes.filter(
      (recipe) => recipe.origin === 'custom' || recipe.favorite,
    ).length,
    mealPlan: guest.mealPlan.length,
    shopping: guest.shopping.length,
  }
  const { profile, goals, ...items } = categories
  const settingsCount =
    profile || goals || Number(!!settings && hasConfiguredSettings(settings))
  const total =
    Object.values(items).reduce((sum, value) => sum + value, 0) +
    settingsCount +
    Number(!sameSyncValue(guest.plannerPreferences, defaultPreferences))
  return { total, categories }
}

export type GuestSummary = ReturnType<typeof summarizeGuestData>
