import type Dexie from 'dexie'
import type { Table } from 'dexie'
import type {
  DiaryEntry,
  Food,
  MealSlot,
  Nutrients,
} from '../../types/nutrition.ts'
import type {
  Ingredient,
  PlanEntry,
  PlannerPreferences,
  Recipe,
  RecipeInput,
  ShoppingItem,
} from '../../types/planner.ts'
import { DomainError } from '../../utils/DomainError.ts'
import { assertDiaryDay, shiftDay } from '../../utils/local-date.ts'
import { assertPortion, isMealSlot } from '../nutrition/food.ts'
import {
  assertIngredient,
  assertPlanDay,
  assertPreferences,
  assertRecipe,
  assertServings,
  defaultPreferences,
  generateDay,
  planDays,
  scaledNutrients,
  textFor,
} from '../planner/planning.ts'
import { mergeShopping } from '../planner/shopping.ts'
import type { PlannerRepository } from './planner-repository.ts'

type Preferences = PlannerPreferences & { id: 'local' }
type FoodRow = Food & { signature?: string }

function recipeMissing() {
  return new DomainError(
    'planning.recipeMissing',
    'The recipe is no longer available.',
  )
}

function assertSlot(slot: MealSlot) {
  if (!isMealSlot(slot)) throw new DomainError('errors.meal', 'Select a meal.')
}

export class IndexedDbPlannerRepository implements PlannerRepository {
  private readonly db: Dexie
  private readonly recipes: Table<Recipe, string>
  private readonly plan: Table<PlanEntry, string>
  private readonly preferences: Table<Preferences, 'local'>
  private readonly shopping: Table<ShoppingItem, string>
  private readonly diary: Table<DiaryEntry, string>
  private readonly foods: Table<FoodRow, string>

  constructor(db: Dexie) {
    this.db = db
    this.recipes = db.table('recipes')
    this.plan = db.table('mealPlan')
    this.preferences = db.table('plannerSettings')
    this.shopping = db.table('shopping')
    this.diary = db.table('entries')
    this.foods = db.table('foods')
  }

  listRecipes() {
    return this.recipes.toArray()
  }

  async saveRecipe(input: RecipeInput, id?: string) {
    assertRecipe(input)
    return this.db.transaction('rw', this.recipes, async () => {
      const previous = id ? await this.recipes.get(id) : undefined
      if (id && previous?.origin !== 'custom') throw recipeMissing()
      const now = Date.now()
      const key = id ?? crypto.randomUUID()
      await this.recipes.put({
        ...input,
        id: key,
        origin: 'custom',
        favorite: previous?.favorite ?? false,
        createdAt: previous?.createdAt ?? now,
        updatedAt: Math.max(now, (previous?.updatedAt ?? -1) + 1),
      })
      return key
    })
  }

  async deleteRecipe(id: string) {
    await this.db.transaction('rw', this.recipes, async () => {
      const recipe = await this.recipes.get(id)
      if (recipe?.origin !== 'custom') throw recipeMissing()
      await this.recipes.delete(id)
    })
  }

  async setRecipeFavorite(id: string, favorite: boolean) {
    if (!(await this.recipes.update(id, { favorite }))) throw recipeMissing()
  }

  async getPreferences() {
    const row = await this.preferences.get('local')
    if (!row) return defaultPreferences
    const { slots, excluded, preferred, difficulty, variety } = row
    return { slots, excluded, preferred, difficulty, variety }
  }

  async savePreferences(preferences: PlannerPreferences) {
    assertPreferences(preferences)
    await this.preferences.put({ ...preferences, id: 'local' })
  }

  private range(from: string, to: string) {
    return this.plan.where('day').between(from, to, true, true)
  }

  private async loggedIds(ids: string[]) {
    if (!ids.length) return new Set<string>()
    const entries = await this.diary.where('planEntryId').anyOf(ids).toArray()
    return new Set(
      entries.flatMap(({ planEntryId }) => (planEntryId ? [planEntryId] : [])),
    )
  }

  async listPlan(from: string, to: string) {
    planDays(from, to)
    return this.db.transaction('r', [this.plan, this.diary], async () => {
      const meals = await this.range(from, to).toArray()
      const logged = await this.loggedIds(meals.map(({ id }) => id))
      return meals.map((entry) => ({ ...entry, logged: logged.has(entry.id) }))
    })
  }

  async savePlannedMeal(
    {
      day,
      slot,
      recipeId,
      servings,
    }: { day: string; slot: MealSlot; recipeId: string; servings: number },
    id?: string,
  ) {
    assertPlanDay(day)
    assertSlot(slot)
    assertServings(servings)
    await this.db.transaction(
      'rw',
      [this.recipes, this.plan, this.diary],
      async () => {
        const recipe = await this.recipes.get(recipeId)
        if (!recipe) throw recipeMissing()
        assertPortion(recipe.gramsPerServing * servings)
        const previous = id ? await this.plan.get(id) : undefined
        if (
          id &&
          (!previous || previous.day !== day || previous.slot !== slot)
        ) {
          throw new DomainError(
            'planning.planMissing',
            'The planned meal changed.',
          )
        }
        const logged = id && (await this.loggedIds([id])).has(id)
        if (logged && id) await this.plan.delete(id)
        await this.plan.put({
          id: logged ? crypto.randomUUID() : (id ?? crypto.randomUUID()),
          day,
          slot,
          recipe,
          servings,
          locked: previous?.locked ?? false,
        })
      },
    )
  }

  async setLocked(id: string, locked: boolean) {
    if (!(await this.plan.update(id, { locked })))
      throw new DomainError('planning.planMissing', 'The planned meal changed.')
  }

  async removePlannedMeal(id: string) {
    await this.plan.delete(id)
  }

  clearPlan(from: string, to: string) {
    planDays(from, to)
    return this.range(from, to).delete()
  }

  async copyPlan(from: string, to: string, length: 1 | 7) {
    const sourceDays = planDays(from, shiftDay(from, length - 1))
    const destinationDays = planDays(to, shiftDay(to, length - 1))
    if (sourceDays.some((day) => destinationDays.includes(day))) {
      throw new DomainError(
        'planning.copyOverlap',
        'Choose a non-overlapping destination.',
      )
    }
    return this.db.transaction('rw', this.plan, async () => {
      const originals = await this.range(
        from,
        sourceDays.at(-1) ?? from,
      ).toArray()
      const current = await this.range(
        to,
        destinationDays.at(-1) ?? to,
      ).toArray()
      const occupied = new Set(current.map(({ day, slot }) => `${day}/${slot}`))
      const copies = originals.flatMap((entry) => {
        const day = destinationDays[sourceDays.indexOf(entry.day)]
        if (!day || occupied.has(`${day}/${entry.slot}`)) return []
        return [{ ...entry, day, id: crypto.randomUUID(), locked: false }]
      })
      await this.plan.bulkAdd(copies)
      return { added: copies.length, skipped: originals.length - copies.length }
    })
  }

  async generatePlan(
    from: string,
    to: string,
    target: Nutrients,
    slot?: MealSlot,
  ) {
    const days = planDays(from, to)
    if (slot) assertSlot(slot)
    if (!Number.isFinite(target.calories) || target.calories <= 0) {
      throw new DomainError(
        'planning.targetRequired',
        'A nutrition target is required.',
      )
    }
    return this.db.transaction(
      'rw',
      [this.plan, this.recipes, this.preferences, this.diary],
      async () => {
        const [recipes, preferences, existing, recent] = await Promise.all([
          this.listRecipes(),
          this.getPreferences(),
          this.range(from, to).toArray(),
          this.range(shiftDay(from, -6), shiftDay(from, -1)).toArray(),
        ])
        const logged = await this.loggedIds(existing.map(({ id }) => id))
        const removals: string[] = []
        const additions: PlanEntry[] = []
        let missing = 0
        for (const day of days) {
          const current = existing.filter((entry) => entry.day === day)
          const fixed = current.filter(
            (entry) =>
              entry.locked ||
              logged.has(entry.id) ||
              Boolean(slot && entry.slot !== slot),
          )
          const avoid = current.filter((entry) => !fixed.includes(entry))
          const selection = {
            day,
            recipes,
            preferences,
            target,
            kept: fixed,
            previous: [...recent, ...avoid, ...additions.slice(-24)],
            slots: slot ? [slot] : preferences.slots,
          }
          const alternatives =
            slot && avoid.length
              ? generateDay({
                  ...selection,
                  recipes: recipes.filter(
                    (recipe) =>
                      !avoid.some((entry) => entry.recipe.id === recipe.id),
                  ),
                })
              : undefined
          const { generated, missing: unavailable } = alternatives?.generated
            .length
            ? alternatives
            : generateDay(selection)
          const filled = new Set(generated.map((entry) => entry.slot))
          removals.push(
            ...avoid
              .filter((entry) => filled.has(entry.slot))
              .map(({ id }) => id),
          )
          additions.push(
            ...generated.map((entry) => ({
              ...entry,
              id: crypto.randomUUID(),
            })),
          )
          missing += unavailable
        }
        await this.plan.bulkDelete(removals)
        await this.plan.bulkAdd(additions)
        return { added: additions.length, missing }
      },
    )
  }

  async logPlannedMeals(ids: string[], servings?: number) {
    if (servings !== undefined && ids.length !== 1)
      throw new DomainError(
        'planning.invalidPortion',
        'Set a serving for a single meal.',
      )
    return this.db.transaction(
      'rw',
      [this.plan, this.diary, this.foods],
      async () => {
        const keys = [...new Set(ids)]
        const meals = await this.plan.bulkGet(keys)
        const logged = await this.loggedIds(keys)
        let added = 0
        for (const meal of meals) {
          if (!meal)
            throw new DomainError(
              'planning.planMissing',
              'The planned meal changed.',
            )
          if (logged.has(meal.id)) continue
          await this.writeDiary(
            meal.recipe,
            meal.day,
            meal.slot,
            servings ?? meal.servings,
            meal.id,
          )
          added++
        }
        return { added, skipped: keys.length - added }
      },
    )
  }

  async logRecipe(id: string, day: string, slot: MealSlot, servings: number) {
    await this.db.transaction(
      'rw',
      [this.recipes, this.diary, this.foods],
      async () => {
        const recipe = await this.recipes.get(id)
        if (!recipe) throw recipeMissing()
        await this.writeDiary(recipe, day, slot, servings)
      },
    )
  }

  private async writeDiary(
    recipe: Recipe,
    day: string,
    slot: MealSlot,
    servings: number,
    planEntryId?: string,
  ) {
    assertDiaryDay(day)
    assertSlot(slot)
    assertServings(servings)
    const portionGrams = servings * recipe.gramsPerServing
    assertPortion(portionGrams)
    const name = textFor(recipe.name, 'en').trim()
    const per100g = scaledNutrients(
      recipe.perServing,
      100 / recipe.gramsPerServing,
    )
    const signature = JSON.stringify([
      'recipe',
      recipe.id,
      recipe.name.en,
      recipe.name.ru,
      recipe.gramsPerServing,
      per100g,
    ])
    const existing = await this.foods
      .where('signature')
      .equals(signature)
      .first()
    const food: Food = {
      id: existing?.id ?? crypto.randomUUID(),
      name,
      localizedName: recipe.name,
      source: 'recipe',
      per100g,
    }
    await this.foods.put({
      ...existing,
      ...food,
      signature,
      lastUsedAt: Date.now(),
    })
    await this.diary.add({
      id: crypto.randomUUID(),
      day,
      slot,
      food,
      portionGrams,
      ...(planEntryId ? { planEntryId } : {}),
    })
  }

  listShopping() {
    return this.shopping.toArray()
  }

  async addShopping(items: Ingredient[]) {
    for (const item of items) {
      assertIngredient({ ...item, amount: 1 })
      if (
        !Number.isFinite(item.amount) ||
        item.amount <= 0 ||
        item.amount > 3_000_000
      ) {
        throw new DomainError(
          'planning.invalidIngredient',
          'Enter a name, quantity, and valid unit.',
        )
      }
    }
    await this.db.transaction('rw', this.shopping, async () => {
      const existing = await this.listShopping()
      await this.shopping.bulkPut(
        mergeShopping(existing, items, () => crypto.randomUUID()),
      )
    })
  }

  async checkShopping(id: string, checked: boolean) {
    await this.shopping.update(id, { checked })
  }

  async removeShopping(id: string) {
    await this.shopping.delete(id)
  }

  async clearShopping(checkedOnly: boolean) {
    if (checkedOnly)
      await this.shopping.filter(({ checked }) => checked).delete()
    else await this.shopping.clear()
  }
}
