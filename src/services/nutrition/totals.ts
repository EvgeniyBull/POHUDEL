import type { Meal, Nutrients } from '../../types/nutrition.ts'

export function sumNutrition(
  meals: readonly Pick<Meal, 'nutrients'>[],
): Nutrients {
  return meals.reduce<Nutrients>(
    (total, { nutrients }) => ({
      calories: total.calories + nutrients.calories,
      proteinGrams: total.proteinGrams + nutrients.proteinGrams,
      fatGrams: total.fatGrams + nutrients.fatGrams,
      carbohydrateGrams: total.carbohydrateGrams + nutrients.carbohydrateGrams,
    }),
    { calories: 0, proteinGrams: 0, fatGrams: 0, carbohydrateGrams: 0 },
  )
}

export function calorieBalance(consumed: number, target: number) {
  return {
    remaining: Math.max(0, target - consumed),
    overTarget: Math.max(0, consumed - target),
  }
}

export function progressPercent(consumed: number, target: number) {
  return Math.min(100, targetPercentage(consumed, target) ?? 0)
}

export function targetPercentage(consumed: number, target: number) {
  if (!Number.isFinite(consumed) || !Number.isFinite(target) || target <= 0)
    return null
  return Math.max(0, (consumed / target) * 100)
}
