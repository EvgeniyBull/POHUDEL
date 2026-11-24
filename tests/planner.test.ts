import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  findOption,
  moveOption,
} from '../src/components/ui/select-navigation.ts'
import { calculateMacros } from '../src/services/nutrition/calculator.ts'
import {
  assertRecipe,
  defaultPreferences,
  generateDay,
  planDays,
  plannedTotals,
  weekStart,
} from '../src/services/planner/planning.ts'
import { starterRecipes } from '../src/services/planner/starter-recipes.ts'
import {
  mergeShopping,
  recipeIngredients,
} from '../src/services/planner/shopping.ts'

test('starter recipes are localized, valid, and distributed across all meal categories', () => {
  assert.equal(starterRecipes.length, 20)
  for (const recipe of starterRecipes) {
    assertRecipe(recipe)
    assert.ok(
      recipe.name.en &&
        recipe.name.ru &&
        recipe.description.en &&
        recipe.description.ru,
    )
    assert.ok(recipe.ingredients.every(({ name }) => name.en && name.ru))
  }
  assert.equal(new Set(starterRecipes.map(({ id }) => id)).size, 20)
  assert.equal(new Set(starterRecipes.flatMap(({ slots }) => slots)).size, 4)
})

test('planner generation is deterministic, respects locks and exclusions, and roughly fits totals', () => {
  const day = '2026-11-24'
  const target = calculateMacros(2200)
  const lockedRecipe = starterRecipes.find(
    ({ id }) => id === 'starter-berry-yogurt',
  )
  assert.ok(lockedRecipe)
  const kept = [
    {
      id: 'locked',
      day,
      slot: 'breakfast' as const,
      recipe: lockedRecipe,
      servings: 1,
      locked: true,
    },
  ]
  const input = {
    day,
    target,
    kept,
    recipes: starterRecipes,
    previous: [],
    preferences: { ...defaultPreferences, excluded: ['тунец', 'broccoli'] },
  }
  const first = generateDay(input)
  assert.deepEqual(first, generateDay(input))
  assert.equal(first.missing, 0)
  assert.equal(first.generated.length, 3)
  assert.ok(
    first.generated.every(
      ({ slot, recipe }) =>
        slot !== 'breakfast' &&
        !recipe.ingredients.some(
          ({ name }) =>
            name.ru?.toLowerCase().includes('тунец') || name.en === 'Broccoli',
        ),
    ),
  )
  const total = plannedTotals([...kept, ...first.generated])
  assert.ok(
    Math.abs(total.calories - target.calories) < 300,
    JSON.stringify(total),
  )
  assert.ok(total.proteinGrams > 70)
  const none = generateDay({ ...input, recipes: [] })
  assert.equal(none.missing, 3)
})

test('weekly ranges use the local calendar and reject invalid spans', () => {
  assert.equal(weekStart('2026-11-29'), '2026-11-23')
  assert.deepEqual(planDays('2028-02-28', '2028-03-01'), [
    '2028-02-28',
    '2028-02-29',
    '2028-03-01',
  ])
  assert.throws(() => planDays('2026-11-25', '2026-11-24'), /31/)
  assert.throws(() => planDays('2026-02-30', '2026-03-01'), /date/)
})

test('shopping scales a recipe yield and merges compatible weights across languages', () => {
  const recipe = starterRecipes[0]
  assert.ok(recipe)
  const ingredient = {
    ...recipe.ingredients[0]!,
    name: { en: 'Beans', ru: 'Фасоль' },
    amount: 100,
    unit: 'g' as const,
  }
  const scaled = recipeIngredients(
    { ...recipe, servings: 2, ingredients: [ingredient] },
    3,
  )
  assert.equal(scaled[0]?.amount, 150)
  const items = mergeShopping(
    [{ ...ingredient, id: 'a', checked: true }],
    [
      { name: { ru: 'фасоль' }, amount: 0.4, unit: 'kg' },
      { name: { en: 'Beans' }, amount: 1, unit: 'piece' },
    ],
    () => 'b',
  )
  assert.deepEqual(
    items.map(({ amount, unit, checked }) => ({ amount, unit, checked })),
    [
      { amount: 500, unit: 'g', checked: false },
      { amount: 1, unit: 'piece', checked: false },
    ],
  )
})

test('select keyboard moves within bounds and type-ahead wraps across localized options', () => {
  assert.equal(moveOption(-1, 'ArrowDown', 4), 0)
  assert.equal(moveOption(-1, 'ArrowUp', 4), 3)
  assert.equal(moveOption(0, 'ArrowUp', 4), 0)
  assert.equal(moveOption(3, 'ArrowDown', 4), 3)
  assert.equal(moveOption(2, 'Home', 4), 0)
  assert.equal(moveOption(1, 'End', 4), 3)
  assert.equal(moveOption(0, 'End', 0), -1)
  const options = ['Английский', 'Русский', 'Испанский']
  assert.equal(findOption(options, 'РУ', 2), 1)
  assert.equal(findOption(options, 'анг', 2), 0)
  assert.equal(findOption(options, 'fra', 2), -1)
})
