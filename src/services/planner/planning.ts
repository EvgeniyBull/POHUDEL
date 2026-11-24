import type { MealSlot, Nutrients } from '../../types/nutrition.ts'
import { difficulties, ingredientUnits } from '../../types/planner.ts'
import type {
  Ingredient,
  LocalizedText,
  PlanEntry,
  PlannerPreferences,
  Recipe,
  RecipeInput,
} from '../../types/planner.ts'
import { DomainError } from '../../utils/DomainError.ts'
import {
  dateFromKey,
  dayNumber,
  localDateKey,
  shiftDay,
} from '../../utils/local-date.ts'
import { isMealSlot, mealSlots } from '../nutrition/food.ts'
import { inRange } from '../nutrition/profile.ts'
import { sumNutrition } from '../nutrition/totals.ts'

export const defaultPreferences: PlannerPreferences = {
  slots: ['breakfast', 'lunch', 'dinner', 'snacks'],
  excluded: [],
  preferred: [],
  difficulty: 'any',
  variety: 'balanced',
}

const slotWeights: Record<MealSlot, number> = {
  breakfast: 0.25,
  lunch: 0.35,
  dinner: 0.3,
  snacks: 0.1,
}
const portions = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5] as const
const nutrientKeys = [
  'calories',
  'proteinGrams',
  'carbohydrateGrams',
  'fatGrams',
] as const

export function textFor(text: LocalizedText, locale: 'en' | 'ru') {
  return text[locale] || text.en || text.ru || ''
}

export function scaledNutrients(
  nutrients: Nutrients,
  portions: number,
): Nutrients {
  return {
    calories: nutrients.calories * portions,
    proteinGrams: nutrients.proteinGrams * portions,
    carbohydrateGrams: nutrients.carbohydrateGrams * portions,
    fatGrams: nutrients.fatGrams * portions,
  }
}

export function plannedTotals(
  entries: readonly Pick<PlanEntry, 'recipe' | 'servings'>[],
) {
  return sumNutrition(
    entries.map(({ recipe, servings }) => ({
      nutrients: scaledNutrients(recipe.perServing, servings),
    })),
  )
}

export function assertPlanDay(day: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    day < '0001-01-01' ||
    localDateKey(dateFromKey(day)) !== day
  ) {
    throw new DomainError('planning.invalidDate', 'Invalid plan date.')
  }
}

export function planDays(from: string, to: string) {
  assertPlanDay(from)
  assertPlanDay(to)
  const length = dayNumber(to) - dayNumber(from) + 1
  if (length < 1 || length > 31)
    throw new DomainError(
      'planning.invalidRange',
      'Select 1 to 31 consecutive days.',
    )
  return Array.from({ length }, (_, index) => shiftDay(from, index))
}

export function weekStart(day: string) {
  return shiftDay(day, -((dateFromKey(day).getDay() + 6) % 7))
}

export function assertServings(servings: number) {
  if (!inRange(servings, 0.1, 30))
    throw new DomainError(
      'planning.invalidPortion',
      'Enter 0.1 to 30 servings.',
    )
}

export function assertIngredient(ingredient: Ingredient) {
  if (
    !textFor(ingredient.name, 'en').trim() ||
    Object.values(ingredient.name).some((name) => name.length > 120) ||
    !inRange(ingredient.amount, 0.01, 100000) ||
    !ingredientUnits.includes(ingredient.unit)
  ) {
    throw new DomainError(
      'planning.invalidIngredient',
      'Enter a name, quantity, and valid unit.',
    )
  }
}

export function assertRecipe(recipe: RecipeInput) {
  if (
    !textFor(recipe.name, 'en').trim() ||
    Object.values(recipe.name).some((name) => name.length > 100) ||
    !recipe.slots.length ||
    recipe.slots.some((slot) => !isMealSlot(slot)) ||
    !recipe.ingredients.length ||
    recipe.ingredients.length > 50 ||
    !recipe.steps.length ||
    recipe.steps.some(
      (step) =>
        !textFor(step, 'en').trim() ||
        Object.values(step).some((text) => text.length > 500),
    )
  ) {
    throw new DomainError(
      'planning.invalidRecipe',
      'Enter a name, meal category, ingredients and preparation steps.',
    )
  }
  recipe.ingredients.forEach(assertIngredient)
  if (
    !Number.isInteger(recipe.servings) ||
    !inRange(recipe.servings, 1, 30) ||
    !inRange(recipe.gramsPerServing, 1, 2000) ||
    (recipe.minutes !== undefined &&
      (!Number.isInteger(recipe.minutes) ||
        !inRange(recipe.minutes, 1, 1440))) ||
    (recipe.difficulty && !difficulties.includes(recipe.difficulty))
  ) {
    throw new DomainError(
      'planning.invalidRecipeSize',
      'Check servings, serving weight and preparation time.',
    )
  }
  const { calories, proteinGrams, fatGrams, carbohydrateGrams } =
    recipe.perServing
  if (
    !inRange(calories, 0, recipe.gramsPerServing * 9) ||
    ![proteinGrams, fatGrams, carbohydrateGrams].every((value) =>
      inRange(value, 0, recipe.gramsPerServing),
    ) ||
    proteinGrams + fatGrams + carbohydrateGrams >
      recipe.gramsPerServing * 1.0001
  ) {
    throw new DomainError(
      'planning.invalidNutrition',
      'Check the per-serving nutrition and serving weight.',
    )
  }
}

export function assertPreferences(preferences: PlannerPreferences) {
  if (
    !preferences.slots.length ||
    new Set(preferences.slots).size !== preferences.slots.length ||
    preferences.slots.some((slot) => !isMealSlot(slot)) ||
    !(
      preferences.difficulty === 'any' ||
      difficulties.includes(preferences.difficulty)
    ) ||
    !['balanced', 'high'].includes(preferences.variety)
  ) {
    throw new DomainError(
      'planning.invalidPreferences',
      'Select at least one meal and valid preferences.',
    )
  }
}

export function normalizeIngredient(value: string) {
  return value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
}

function tokens(value: string) {
  return normalizeIngredient(value)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

function searchNames(recipe: Recipe) {
  return [
    ...Object.values(recipe.name),
    ...recipe.ingredients.flatMap(({ name }) => Object.values(name)),
    ...recipe.tags,
  ].map(tokens)
}

function includesPhrase(names: string[][], phrase: string) {
  const wanted = tokens(phrase)
  return (
    wanted.length > 0 &&
    names.some((words) =>
      words.some((_, offset) =>
        wanted.every((word, index) => words[offset + index] === word),
      ),
    )
  )
}

type Candidate = Omit<PlanEntry, 'id'>
type Beam = {
  entries: Candidate[]
  total: Nutrients
  cost: number
  rank: number
}

function distance(actual: Nutrients, target: Nutrients) {
  return nutrientKeys.reduce(
    (score, key) =>
      score +
      ((key === 'calories' ? 2.5 : 0.8) * Math.abs(actual[key] - target[key])) /
        Math.max(1, target[key]),
    0,
  )
}

export function generateDay({
  day,
  recipes,
  target,
  preferences,
  kept,
  previous,
  slots = preferences.slots,
}: {
  day: string
  recipes: readonly Recipe[]
  target: Nutrients
  preferences: PlannerPreferences
  kept: readonly PlanEntry[]
  previous: readonly PlanEntry[]
  slots?: readonly MealSlot[]
}) {
  const available = mealSlots.filter(
    (slot) =>
      slots.includes(slot) && !kept.some((entry) => entry.slot === slot),
  )
  const recognized = recipes
    .map((recipe) => ({ recipe, names: searchNames(recipe) }))
    .filter(
      ({ recipe, names }) =>
        recipe.perServing.calories > 0 &&
        !preferences.excluded.some((phrase) => includesPhrase(names, phrase)) &&
        (preferences.difficulty === 'any' ||
          !recipe.difficulty ||
          difficulties.indexOf(recipe.difficulty) <=
            difficulties.indexOf(preferences.difficulty)),
    )
    .sort((a, b) => a.recipe.id.localeCompare(b.recipe.id))
  const fixed = plannedTotals(kept)
  const remaining = Math.max(0, target.calories - fixed.calories)
  const weight = available.reduce((sum, slot) => sum + slotWeights[slot], 0)
  let beam: Beam[] = [{ entries: [], total: fixed, cost: 0, rank: 0 }]
  let assignedWeight = 0

  for (const slot of available) {
    const candidates = recognized.filter(({ recipe }) =>
      recipe.slots.includes(slot),
    )
    if (!candidates.length || remaining <= 0) continue
    const slotTarget = (remaining * slotWeights[slot]) / weight
    assignedWeight += slotWeights[slot]
    const interimTarget = scaledNutrients(
      target,
      Math.min(
        1,
        (fixed.calories + (remaining * assignedWeight) / weight) /
          target.calories,
      ),
    )
    const next: Beam[] = []
    for (const state of beam) {
      for (const { recipe, names } of candidates) {
        const seen = previous.reduce(
          (count, entry) => count + Number(entry.recipe.id === recipe.id),
          0,
        )
        const sameDay = [...kept, ...state.entries].some(
          (entry) => entry.recipe.id === recipe.id,
        )
        const preferred = preferences.preferred.some((phrase) =>
          includesPhrase(names, phrase),
        )
        for (const servings of portions) {
          const entry = { day, slot, recipe, servings, locked: false }
          const nutrients = scaledNutrients(recipe.perServing, servings)
          const total = sumNutrition([
            { nutrients: state.total },
            { nutrients },
          ])
          const cost =
            state.cost +
            (Math.abs(nutrients.calories - slotTarget) /
              Math.max(1, slotTarget)) *
              0.35 +
            Math.abs(1 - servings) * 0.13 +
            Math.min(5, seen) * (preferences.variety === 'high' ? 0.33 : 0.17) +
            (sameDay ? 0.6 : 0) -
            (preferred ? 0.15 : 0)
          next.push({
            entries: [...state.entries, entry],
            total,
            cost,
            rank: cost + distance(total, interimTarget),
          })
        }
      }
    }
    beam = next.sort((a, b) => a.rank - b.rank).slice(0, 12)
  }

  const generated = beam[0]?.entries ?? []
  return { generated, missing: available.length - generated.length }
}
