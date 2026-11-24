import type {
  GoalConfiguration,
  GoalMode,
  Nutrients,
  ProfileSettings,
  TargetPlan,
  UserProfile,
} from '../../types/nutrition.ts'
import { DomainError } from '../../utils/DomainError.ts'
import { calculateNutritionPlan } from './calculator.ts'

export const goalModes = ['automatic', 'custom', 'none'] as const
export const customLimits = {
  calories: { min: 1000, max: 15000 },
  grams: { min: 0, max: 1500 },
}
export type GoalSelection = { mode: GoalMode; custom?: Nutrients }

export function goalMode(settings: ProfileSettings): GoalMode {
  return (
    settings.goals?.mode ??
    (settings.plan.kind === 'tracking-only'
      ? 'none'
      : settings.plan.kind === 'custom'
        ? 'custom'
        : 'automatic')
  )
}

export function planNutrients(plan: TargetPlan) {
  return plan.kind === 'tracking-only' ? null : plan.nutrients
}

export function validateCustomTargets(target: Nutrients) {
  const { calories, proteinGrams, carbohydrateGrams, fatGrams } = target
  if (
    !Number.isInteger(calories) ||
    calories < customLimits.calories.min ||
    calories > customLimits.calories.max
  )
    throw new DomainError(
      'targetModes.invalidCalories',
      'Enter a supported calorie target.',
    )
  if (
    [proteinGrams, carbohydrateGrams, fatGrams].some(
      (grams) =>
        !Number.isFinite(grams) ||
        grams < customLimits.grams.min ||
        grams > customLimits.grams.max,
    )
  )
    throw new DomainError(
      'targetModes.invalidMacros',
      'Enter supported macronutrient targets.',
    )
}

export function macroEnergy(target: Nutrients) {
  return (
    4 * (target.proteinGrams + target.carbohydrateGrams) + 9 * target.fatGrams
  )
}

export function selectedPlan(
  profile: UserProfile | null,
  selection: GoalSelection,
): TargetPlan {
  if (selection.mode === 'none')
    return { kind: 'tracking-only', reason: 'none' }
  if (selection.mode === 'custom') {
    if (!selection.custom)
      throw new DomainError(
        'targetModes.invalidMacros',
        'Enter custom targets.',
      )
    validateCustomTargets(selection.custom)
    return { kind: 'custom', nutrients: selection.custom }
  }
  if (!profile)
    throw new DomainError(
      'targetModes.needsProfile',
      'Complete the calculation inputs.',
    )
  return calculateNutritionPlan(profile)
}

export function recordGoal(
  previous: ProfileSettings | undefined,
  selection: GoalSelection,
  plan: TargetPlan,
  today: string,
): GoalConfiguration {
  const nutrients = planNutrients(plan)
  const history = previous?.goals?.history ?? []
  const activeBefore =
    history.filter(({ from }) => from <= today).at(-1)?.nutrients ?? null
  const later = history.filter(({ from }) => from > today)
  const earlier = history.filter(({ from }) => from < today)
  const beforeToday = earlier.at(-1)?.nutrients ?? null
  const custom = selection.custom ?? previous?.goals?.custom
  const nextHistory =
    JSON.stringify(activeBefore) === JSON.stringify(nutrients) && history.length
      ? history
      : [
          ...earlier,
          ...(JSON.stringify(beforeToday) === JSON.stringify(nutrients)
            ? []
            : [{ from: today, nutrients }]),
          ...later,
        ]
  return {
    mode: selection.mode,
    ...(custom ? { custom } : {}),
    history: nextHistory,
  }
}

export function targetsForDay(
  settings: ProfileSettings,
  day: string,
  today: string,
) {
  if (day === today) return planNutrients(settings.plan)
  return (
    settings.goals?.history.filter(({ from }) => from <= day).at(-1)
      ?.nutrients ?? null
  )
}
