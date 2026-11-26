import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import Dexie from 'dexie'
import { calculateMacros } from '../src/services/nutrition/calculator.ts'
import { summarizeDiary } from '../src/services/nutrition/food.ts'
import {
  defaultPreferences,
  plannedTotals,
} from '../src/services/planner/planning.ts'
import { recipeIngredients } from '../src/services/planner/shopping.ts'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import type { RecipeInput } from '../src/types/planner.ts'
import { localDateKey, shiftDay } from '../src/utils/local-date.ts'

const today = localDateKey()
const recipeInput: RecipeInput = {
  name: { en: 'Cedar bowl', ru: 'Боул' },
  description: { en: 'Rice and chicken' },
  ingredients: [
    {
      name: { en: 'Chicken breast', ru: 'Куриная грудка' },
      amount: 200,
      unit: 'g',
    },
  ],
  steps: [{ en: 'Warm the cooked chicken.' }],
  slots: ['lunch'],
  servings: 2,
  gramsPerServing: 250,
  perServing: {
    calories: 409.3,
    proteinGrams: 42.15,
    fatGrams: 8.5,
    carbohydrateGrams: 21.1,
  },
  minutes: 8,
  difficulty: 'easy',
  tags: [],
  notes: {},
}

test('guest v3 saves custom recipes and built-in planned meals without secure-context UUIDs', async (t) => {
  const name = 'guest-planner-http-' + crypto.randomUUID()
  const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID')
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    value: undefined,
  })
  t.after(() => {
    Reflect.deleteProperty(crypto, 'randomUUID')
    if (original) Object.defineProperty(crypto, 'randomUUID', original)
  })
  let db = new IndexedDbNutritionRepository(name)
  const schema = new Dexie(name)
  try {
    assert.equal(db.diaryJournal, undefined)
    const customId = await db.planner.saveRecipe(recipeInput)
    const starter = (await db.planner.listRecipes()).find(
      ({ origin }) => origin === 'starter',
    )
    assert.ok(starter)
    await db.planner.savePlannedMeal({
      day: today,
      slot: 'lunch',
      servings: 1,
      recipeId: starter.id,
    })
    await db.planner.savePlannedMeal({
      day: today,
      slot: 'dinner',
      servings: 2,
      recipeId: customId,
    })
    db.close()
    await schema.open()
    assert.equal(schema.verno, 3)
    assert.deepEqual(schema.tables.map(({ name }) => name).sort(), [
      'entries',
      'foods',
      'mealPlan',
      'plannerSettings',
      'preferences',
      'recipes',
      'settings',
      'shopping',
      'weights',
    ])
    schema.close()
    db = new IndexedDbNutritionRepository(name)
    const plan = await db.planner.listPlan(today, today)
    assert.deepEqual(
      plan.map(({ recipe }) => recipe.id).sort(),
      [starter.id, customId].sort(),
    )
    assert.deepEqual(
      (await db.planner.listRecipes()).find(({ id }) => id === customId)
        ?.perServing,
      recipeInput.perServing,
    )
  } finally {
    schema.close()
    await db.deleteDatabase()
  }
})

test('migration from version 2 retains previous diary/preferences and seeds recipes', async () => {
  const name = `planner-migrate-${crypto.randomUUID()}`
  const old = new Dexie(name)
  old.version(2).stores({
    settings: 'id',
    preferences: 'id',
    foods: 'id, &signature',
    entries: 'id, day, [day+slot]',
    weights: 'day',
  })
  const legacy = {
    id: 'old-log',
    day: today,
    slot: 'lunch',
    portionGrams: 100,
    food: {
      id: 'old-food',
      name: 'Original food',
      source: 'custom',
      per100g: recipeInput.perServing,
    },
  }
  await old.table('entries').add(legacy)
  await old.table('preferences').add({ id: 'local', language: 'ru' })
  await old.table('weights').add({ day: today, weightKg: 75 })
  old.close()
  const db = new IndexedDbNutritionRepository(name)
  try {
    assert.deepEqual(await db.listDiary(today), [legacy])
    assert.equal(await db.getLanguage(), 'ru')
    assert.deepEqual(await db.listWeights(), [{ day: today, weightKg: 75 }])
    assert.equal((await db.planner.listRecipes()).length, 20)
  } finally {
    await db.deleteDatabase()
  }
})

test('custom recipes persist, preserve manual values, and can be edited, favorited, and deleted', async () => {
  const name = `recipes-${crypto.randomUUID()}`
  let db = new IndexedDbNutritionRepository(name)
  try {
    const id = await db.planner.saveRecipe(recipeInput)
    await db.planner.setRecipeFavorite(id, true)
    await db.planner.saveRecipe(
      { ...recipeInput, name: { en: 'Edited bowl' } },
      id,
    )
    await db.planner.savePreferences({
      ...defaultPreferences,
      slots: ['breakfast', 'dinner'],
      excluded: ['Tuna'],
    })
    db.close()
    db = new IndexedDbNutritionRepository(name)
    const recipe = (await db.planner.listRecipes()).find(
      (value) => value.id === id,
    )
    assert.ok(recipe)
    assert.equal(recipe.favorite, true)
    assert.equal(recipe.name.en, 'Edited bowl')
    assert.deepEqual(recipe.perServing, recipeInput.perServing)
    assert.deepEqual((await db.planner.getPreferences()).slots, [
      'breakfast',
      'dinner',
    ])
    await db.planner.deleteRecipe(id)
    assert.equal(
      (await db.planner.listRecipes()).some((row) => row.id === id),
      false,
    )
    await assert.rejects(
      db.planner.saveRecipe(recipeInput, id),
      /no longer available/,
    )
  } finally {
    await db.deleteDatabase()
  }
})

test('daily and weekly plans support replacement, locks, copy and clearing independent of source', async () => {
  const db = new IndexedDbNutritionRepository(
    `meal-plan-${crypto.randomUUID()}`,
  )
  const plan = db.planner
  try {
    const id = await plan.saveRecipe(recipeInput)
    await plan.savePlannedMeal({
      day: today,
      slot: 'lunch',
      recipeId: id,
      servings: 1.5,
    })
    const [initial] = await plan.listPlan(today, today)
    assert.ok(initial)
    assert.equal(
      plannedTotals([initial]).calories,
      recipeInput.perServing.calories * 1.5,
    )
    const replacement = (await plan.listRecipes()).find(
      ({ id }) => id === 'starter-chicken-rice',
    )
    assert.ok(replacement)
    await plan.savePlannedMeal(
      { day: today, slot: 'lunch', recipeId: replacement.id, servings: 1 },
      initial.id,
    )
    await plan.setLocked(initial.id, true)
    const daily = await plan.generatePlan(today, today, calculateMacros(2200))
    assert.equal(daily.added, 3)
    assert.equal(
      (await plan.listPlan(today, today)).find(({ id }) => id === initial.id)
        ?.recipe.id,
      replacement.id,
    )
    const tomorrow = shiftDay(today, 1)
    assert.deepEqual(await plan.copyPlan(today, tomorrow, 1), {
      added: 4,
      skipped: 0,
    })
    assert.deepEqual(await plan.copyPlan(today, tomorrow, 1), {
      added: 0,
      skipped: 4,
    })
    const last = shiftDay(today, 6)
    const generated = await plan.generatePlan(
      today,
      last,
      calculateMacros(2200),
    )
    assert.equal(generated.added, 27)
    const week = await plan.listPlan(today, last)
    assert.equal(week.length, 28)
    assert.equal(new Set(week.map(({ day }) => day)).size, 7)
    assert.deepEqual(await plan.copyPlan(today, shiftDay(today, 7), 7), {
      added: 28,
      skipped: 0,
    })
    assert.equal(await plan.clearPlan(today, last), 28)
    assert.deepEqual(await plan.listPlan(today, last), [])
    assert.equal(
      (await plan.listPlan(shiftDay(today, 7), shiftDay(today, 13))).length,
      28,
    )
  } finally {
    await db.deleteDatabase()
  }
})

test('planned meals log adjusted servings atomically, with snapshots and duplicate protection', async () => {
  const db = new IndexedDbNutritionRepository(
    `planned-logs-${crypto.randomUUID()}`,
  )
  const plan = db.planner
  try {
    const id = await plan.saveRecipe(recipeInput)
    await plan.savePlannedMeal({
      day: today,
      slot: 'lunch',
      recipeId: id,
      servings: 2,
    })
    await plan.saveRecipe(
      {
        ...recipeInput,
        perServing: { ...recipeInput.perServing, calories: 500 },
      },
      id,
    )
    const [meal] = await plan.listPlan(today, today)
    assert.ok(meal)
    const requests = await Promise.all([
      plan.logPlannedMeals([meal.id], 1.25),
      plan.logPlannedMeals([meal.id], 1.25),
    ])
    assert.deepEqual(requests.map(({ added }) => added).sort(), [0, 1])
    const entries = await db.listDiary(today)
    const [entry] = entries
    assert.ok(entry)
    assert.equal(entry.portionGrams, 312.5)
    assert.equal(entry.food.localizedName?.ru, 'Боул')
    assert.ok(
      Math.abs(summarizeDiary(entries).consumed.calories - 409.3 * 1.25) < 1e-8,
    )
    assert.equal((await plan.listPlan(today, today))[0]?.logged, true)
    await db.saveEntry(
      {
        day: today,
        slot: 'lunch',
        portionGrams: 100,
        food: { foodId: entry.food.id },
      },
      entry.id,
    )
    assert.equal((await plan.listPlan(today, today))[0]?.servings, 2)
    assert.equal(
      (await plan.listPlan(today, today))[0]?.recipe.perServing.calories,
      409.3,
    )
    const preview = await db.listMeal({ day: today, slot: 'lunch' })
    assert.deepEqual(
      await db.copyMeal(
        { day: today, slot: 'lunch' },
        { day: today, slot: 'dinner' },
        preview,
      ),
      { added: 1, skipped: 0 },
    )
    await plan.removePlannedMeal(meal.id)
    assert.equal((await db.listDiary(today)).length, 2)
  } finally {
    await db.deleteDatabase()
  }
})

test('shopping items aggregate, persist checked state, and can be removed or cleared', async () => {
  const name = `shopping-${crypto.randomUUID()}`
  let db = new IndexedDbNutritionRepository(name)
  try {
    const recipeId = await db.planner.saveRecipe(recipeInput)
    const recipe = (await db.planner.listRecipes()).find(
      ({ id }) => id === recipeId,
    )
    assert.ok(recipe)
    await db.planner.addShopping(recipeIngredients(recipe, 3))
    await db.planner.addShopping([
      { name: { ru: 'Куриная грудка' }, amount: 0.2, unit: 'kg' },
    ])
    const [item] = await db.planner.listShopping()
    assert.ok(item)
    assert.equal(item.amount, 500)
    await db.planner.checkShopping(item.id, true)
    db.close()
    db = new IndexedDbNutritionRepository(name)
    assert.equal((await db.planner.listShopping())[0]?.checked, true)
    await db.planner.checkShopping(item.id, false)
    assert.equal((await db.planner.listShopping())[0]?.checked, false)
    await db.planner.addShopping([
      { name: { en: 'Manual' }, amount: 1, unit: 'piece' },
    ])
    const manual = (await db.planner.listShopping()).find(
      ({ name }) => name.en === 'Manual',
    )
    assert.ok(manual)
    await db.planner.removeShopping(manual.id)
    await db.planner.checkShopping(item.id, true)
    await db.planner.clearShopping(true)
    assert.deepEqual(await db.planner.listShopping(), [])
    await db.planner.addShopping(recipeIngredients(recipe, 1))
    await db.planner.clearShopping(false)
    assert.deepEqual(await db.planner.listShopping(), [])
  } finally {
    await db.deleteDatabase()
  }
})

test('a failed batch log leaves both the diary and plan consumption state intact', async () => {
  const db = new IndexedDbNutritionRepository(
    `atomic-logs-${crypto.randomUUID()}`,
  )
  const tomorrow = shiftDay(today, 1)
  try {
    const id = await db.planner.saveRecipe(recipeInput)
    await db.planner.savePlannedMeal({
      day: today,
      slot: 'lunch',
      recipeId: id,
      servings: 1,
    })
    await db.planner.savePlannedMeal({
      day: tomorrow,
      slot: 'lunch',
      recipeId: id,
      servings: 1,
    })
    const plan = await db.planner.listPlan(today, tomorrow)
    assert.equal(plan.length, 2)
    await assert.rejects(
      db.planner.logPlannedMeals(plan.map(({ id }) => id)),
      /date/,
    )
    assert.deepEqual(await db.listDiary(today), [])
    assert.equal(
      (await db.planner.listPlan(today, tomorrow)).some(({ logged }) => logged),
      false,
    )
    assert.equal(
      (await db.listFoods()).some(({ source }) => source === 'recipe'),
      false,
    )
  } finally {
    await db.deleteDatabase()
  }
})
