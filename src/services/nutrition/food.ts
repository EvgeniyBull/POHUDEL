import { DomainError } from '../../utils/DomainError.ts'
import type {
  DiaryEntry,
  DiaryEntryInput,
  Food,
  Meal,
  MealSlot,
  Nutrients,
} from '../../types/nutrition.ts'
import { assertDiaryDay } from '../../utils/local-date.ts'
import { inRange } from './profile.ts'
import { sumNutrition } from './totals.ts'

export const mealSlots = ['breakfast', 'lunch', 'dinner', 'snacks'] as const

export function isMealSlot(value: string): value is MealSlot {
  return mealSlots.some((slot) => slot === value)
}

export function assertPortion(portionGrams: number) {
  if (!inRange(portionGrams, 0.1, 5000))
    throw new DomainError(
      'errors.portion',
      'Enter a portion from 0.1 to 5,000 g.',
    )
}

export function assertDiaryEntry(input: DiaryEntryInput) {
  assertDiaryDay(input.day)
  if (!isMealSlot(input.slot))
    throw new DomainError('errors.meal', 'Select a meal.')
  assertPortion(input.portionGrams)
  if ('foodId' in input.food) {
    if (!input.food.foodId.trim())
      throw new DomainError(
        'errors.food',
        'Select a food from the results or enter a custom food.',
      )
    return
  }

  const { name, per100g } = input.food
  if (name.trim().length === 0 || name.trim().length > 100) {
    throw new DomainError(
      'errors.foodName',
      'Enter a food name between 1 and 100 characters.',
    )
  }
  const { calories, proteinGrams, fatGrams, carbohydrateGrams } = per100g
  if (!inRange(calories, 0, 900))
    throw new DomainError(
      'errors.foodCalories',
      'Enter 0 to 900 kcal per 100 g.',
    )
  const macros = [proteinGrams, fatGrams, carbohydrateGrams]
  if (
    !macros.every((value) => inRange(value, 0, 100)) ||
    macros.reduce((a, b) => a + b, 0) > 100.01
  ) {
    throw new DomainError(
      'errors.foodMacros',
      'Protein, fat, and carbs must total up to 100 g per 100 g.',
    )
  }
}

export function calculatePortion(
  per100g: Nutrients,
  portionGrams: number,
): Nutrients {
  assertPortion(portionGrams)
  const multiplier = portionGrams / 100
  return {
    calories: per100g.calories * multiplier,
    proteinGrams: per100g.proteinGrams * multiplier,
    fatGrams: per100g.fatGrams * multiplier,
    carbohydrateGrams: per100g.carbohydrateGrams * multiplier,
  }
}

export function summarizeDiary(entries: readonly DiaryEntry[]) {
  const groups = new Map<
    MealSlot,
    { foods: Food[]; portions: { nutrients: Nutrients }[] }
  >()
  for (const entry of entries) {
    const group = groups.get(entry.slot) ?? { foods: [], portions: [] }
    group.foods.push(entry.food)
    group.portions.push({
      nutrients: calculatePortion(entry.food.per100g, entry.portionGrams),
    })
    groups.set(entry.slot, group)
  }

  const meals: Meal[] = []
  for (const [slot, group] of groups) {
    meals.push({
      slot,
      foods: group.foods,
      nutrients: sumNutrition(group.portions),
    })
  }
  return { meals, consumed: sumNutrition(meals) }
}
