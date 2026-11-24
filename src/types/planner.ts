import type { Language, MealSlot, Nutrients } from './nutrition.ts'

export type LocalizedText = Partial<Record<Language, string>>

export const ingredientUnits = [
  'g',
  'kg',
  'ml',
  'l',
  'piece',
  'tsp',
  'tbsp',
  'none',
] as const
export type IngredientUnit = (typeof ingredientUnits)[number]

export const difficulties = ['easy', 'medium', 'hard'] as const
export type Difficulty = (typeof difficulties)[number]

export interface Ingredient {
  name: LocalizedText
  amount: number
  unit: IngredientUnit
}

export interface RecipeInput {
  photo?: { kind: 'catalog'; id: string } | { kind: 'upload'; dataUrl: string }
  name: LocalizedText
  description: LocalizedText
  slots: MealSlot[]
  ingredients: Ingredient[]
  steps: LocalizedText[]
  servings: number
  gramsPerServing: number
  perServing: Nutrients
  minutes?: number
  difficulty?: Difficulty
  tags: string[]
  notes: LocalizedText
}

export interface Recipe extends RecipeInput {
  id: string
  origin: 'starter' | 'custom'
  favorite: boolean
  createdAt: number
  updatedAt: number
}

export interface PlanEntry {
  id: string
  day: string
  slot: MealSlot
  recipe: Recipe
  servings: number
  locked: boolean
}

export interface PlannedMeal extends PlanEntry {
  logged: boolean
}

export interface PlannerPreferences {
  slots: MealSlot[]
  excluded: string[]
  preferred: string[]
  difficulty: Difficulty | 'any'
  variety: 'balanced' | 'high'
}

export interface ShoppingItem extends Ingredient {
  id: string
  checked: boolean
}
