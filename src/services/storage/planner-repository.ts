import type { MealSlot, Nutrients } from '../../types/nutrition.ts'
import type {
  Ingredient,
  PlannedMeal,
  PlannerPreferences,
  Recipe,
  RecipeInput,
  ShoppingItem,
} from '../../types/planner.ts'

export interface PlannerRepository {
  listRecipes(): Promise<Recipe[]>
  saveRecipe(input: RecipeInput, id?: string): Promise<string>
  deleteRecipe(id: string): Promise<void>
  setRecipeFavorite(id: string, favorite: boolean): Promise<void>
  getPreferences(): Promise<PlannerPreferences>
  savePreferences(preferences: PlannerPreferences): Promise<void>
  listPlan(from: string, to: string): Promise<PlannedMeal[]>
  savePlannedMeal(
    input: { day: string; slot: MealSlot; recipeId: string; servings: number },
    id?: string,
  ): Promise<void>
  setLocked(id: string, locked: boolean): Promise<void>
  removePlannedMeal(id: string): Promise<void>
  clearPlan(from: string, to: string): Promise<number>
  copyPlan(
    from: string,
    to: string,
    length: 1 | 7,
  ): Promise<{ added: number; skipped: number }>
  generatePlan(
    from: string,
    to: string,
    target: Nutrients,
    slot?: MealSlot,
  ): Promise<{ added: number; missing: number }>
  logPlannedMeals(
    ids: string[],
    servings?: number,
  ): Promise<{ added: number; skipped: number }>
  logRecipe(
    id: string,
    day: string,
    slot: MealSlot,
    servings: number,
  ): Promise<void>
  listShopping(): Promise<ShoppingItem[]>
  addShopping(items: Ingredient[]): Promise<void>
  checkShopping(id: string, checked: boolean): Promise<void>
  removeShopping(id: string): Promise<void>
  clearShopping(checkedOnly: boolean): Promise<void>
}
