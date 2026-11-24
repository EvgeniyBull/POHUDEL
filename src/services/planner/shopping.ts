import type { Ingredient, Recipe, ShoppingItem } from '../../types/planner.ts'
import { normalizeIngredient } from './planning.ts'

export function recipeIngredients(
  recipe: Recipe,
  servings: number,
): Ingredient[] {
  return recipe.ingredients.map((ingredient) => ({
    ...ingredient,
    amount: (ingredient.amount * servings) / recipe.servings,
  }))
}

function standardized(ingredient: Ingredient): Ingredient {
  if (ingredient.unit === 'kg')
    return { ...ingredient, unit: 'g', amount: ingredient.amount * 1000 }
  if (ingredient.unit === 'l')
    return { ...ingredient, unit: 'ml', amount: ingredient.amount * 1000 }
  return ingredient
}

export function mergeShopping(
  existing: readonly ShoppingItem[],
  added: readonly Ingredient[],
  id: () => string,
): ShoppingItem[] {
  const items = existing.map((item) => ({ ...item }))
  for (const raw of added) {
    // Very small scaled ingredients remain valid when a recipe portion is fractional.
    const ingredient = standardized(raw)
    const names = Object.values(ingredient.name).map(normalizeIngredient)
    const match = items.find(
      (item) =>
        item.unit === ingredient.unit &&
        Object.values(item.name).some((name) =>
          names.includes(normalizeIngredient(name)),
        ),
    )
    if (match) {
      match.amount += ingredient.amount
      match.checked = false
      match.name = { ...match.name, ...ingredient.name }
    } else {
      items.push({ ...ingredient, id: id(), checked: false })
    }
  }
  return items
}
