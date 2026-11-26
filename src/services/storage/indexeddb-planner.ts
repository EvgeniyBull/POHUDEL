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
import { createRecordId } from '../../utils/record-id.ts'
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
import type { DiaryJournal } from './diary-journal.ts'
import { sameSyncValue } from '../supabase/settings-sync-version.ts'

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
  private readonly diaryJournal?: DiaryJournal

  constructor(db: Dexie, diaryJournal?: DiaryJournal) {
    this.db = db
    this.diaryJournal = diaryJournal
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

  private get syncStores() {
    return this.diaryJournal?.stores ?? []
  }

  private recordRecipe(id: string, value?: Recipe) {
    return this.diaryJournal?.recordChange(
      value
        ? { entity: 'recipe', id: 'recipe:' + id, kind: 'upsert', value }
        : { entity: 'recipe', id: 'recipe:' + id, kind: 'delete' },
    )
  }

  private recordMeal(id: string, value?: PlanEntry) {
    return this.diaryJournal?.recordChange(
      value
        ? {
            entity: 'plannedMeal',
            id: 'plannedMeal:' + id,
            kind: 'upsert',
            value,
          }
        : { entity: 'plannedMeal', id: 'plannedMeal:' + id, kind: 'delete' },
    )
  }

  private recordShopping(id: string, value?: ShoppingItem) {
    return this.diaryJournal?.recordChange(
      value
        ? {
            entity: 'shoppingItem',
            id: 'shoppingItem:' + id,
            kind: 'upsert',
            value,
          }
        : { entity: 'shoppingItem', id: 'shoppingItem:' + id, kind: 'delete' },
    )
  }

  async saveRecipe(input: RecipeInput, id?: string) {
    assertRecipe(input)
    return this.db.transaction(
      'rw',
      [this.recipes, ...this.syncStores],
      async () => {
        const previous = id ? await this.recipes.get(id) : undefined
        if (id && previous?.origin !== 'custom') throw recipeMissing()
        const now = Date.now()
        const key = id ?? createRecordId()
        const value: Recipe = {
          ...input,
          id: key,
          origin: 'custom',
          favorite: previous?.favorite ?? false,
          createdAt: previous?.createdAt ?? now,
          updatedAt: Math.max(now, (previous?.updatedAt ?? -1) + 1),
        }
        await this.recipes.put(value)
        await this.recordRecipe(key, value)
        return key
      },
    )
  }

  async deleteRecipe(id: string) {
    await this.db.transaction(
      'rw',
      [this.recipes, ...this.syncStores],
      async () => {
        const recipe = await this.recipes.get(id)
        if (recipe?.origin !== 'custom') throw recipeMissing()
        await this.recipes.delete(id)
        await this.recordRecipe(id)
      },
    )
  }

  async setRecipeFavorite(id: string, favorite: boolean) {
    await this.db.transaction(
      'rw',
      [this.recipes, ...this.syncStores],
      async () => {
        const previous = await this.recipes.get(id)
        if (!previous) throw recipeMissing()
        if (previous.favorite === favorite) return
        const value = { ...previous, favorite }
        await this.recipes.put(value)
        await this.recordRecipe(id, value)
      },
    )
  }

  async getPreferences() {
    const row = await this.preferences.get('local')
    if (!row) return defaultPreferences
    const { slots, excluded, preferred, difficulty, variety } = row
    return { slots, excluded, preferred, difficulty, variety }
  }

  async savePreferences(preferences: PlannerPreferences) {
    assertPreferences(preferences)
    await this.db.transaction(
      'rw',
      [this.preferences, ...this.syncStores],
      async () => {
        await this.preferences.put({ ...preferences, id: 'local' })
        await this.diaryJournal?.recordChange({
          entity: 'plannerPreferences',
          id: 'plannerPreferences:local',
          kind: 'upsert',
          value: preferences,
        })
      },
    )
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
      [this.recipes, this.plan, this.diary, ...this.syncStores],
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
        if (logged && id) {
          await this.plan.delete(id)
          await this.recordMeal(id)
        }
        const value = {
          id: logged ? createRecordId() : (id ?? createRecordId()),
          day,
          slot,
          recipe,
          servings,
          locked: previous?.locked ?? false,
        }
        await this.plan.put(value)
        await this.recordMeal(value.id, value)
      },
    )
  }

  async setLocked(id: string, locked: boolean) {
    await this.db.transaction(
      'rw',
      [this.plan, ...this.syncStores],
      async () => {
        const previous = await this.plan.get(id)
        if (!previous)
          throw new DomainError(
            'planning.planMissing',
            'The planned meal changed.',
          )
        if (previous.locked === locked) return
        const value = { ...previous, locked }
        await this.plan.put(value)
        await this.recordMeal(id, value)
      },
    )
  }

  async removePlannedMeal(id: string) {
    await this.db.transaction(
      'rw',
      [this.plan, ...this.syncStores],
      async () => {
        if (!(await this.plan.get(id))) return
        await this.plan.delete(id)
        await this.recordMeal(id)
      },
    )
  }

  clearPlan(from: string, to: string) {
    planDays(from, to)
    return this.db.transaction(
      'rw',
      [this.plan, ...this.syncStores],
      async () => {
        const range = this.range(from, to)
        const keys = this.diaryJournal ? await range.primaryKeys() : []
        const count = await range.delete()
        for (const id of keys) await this.recordMeal(id)
        return count
      },
    )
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
    return this.db.transaction(
      'rw',
      [this.plan, ...this.syncStores],
      async () => {
        const originals = await this.range(
          from,
          sourceDays.at(-1) ?? from,
        ).toArray()
        const current = await this.range(
          to,
          destinationDays.at(-1) ?? to,
        ).toArray()
        const occupied = new Set(
          current.map(({ day, slot }) => `${day}/${slot}`),
        )
        const copies = originals.flatMap((entry) => {
          const day = destinationDays[sourceDays.indexOf(entry.day)]
          if (!day || occupied.has(`${day}/${entry.slot}`)) return []
          return [{ ...entry, day, id: createRecordId(), locked: false }]
        })
        await this.plan.bulkAdd(copies)
        if (this.diaryJournal)
          for (const value of copies) await this.recordMeal(value.id, value)
        return {
          added: copies.length,
          skipped: originals.length - copies.length,
        }
      },
    )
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
      [
        this.plan,
        this.recipes,
        this.preferences,
        this.diary,
        ...this.syncStores,
      ],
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
              id: createRecordId(),
            })),
          )
          missing += unavailable
        }
        await this.plan.bulkDelete(removals)
        await this.plan.bulkAdd(additions)
        if (this.diaryJournal) {
          for (const id of removals) await this.recordMeal(id)
          for (const value of additions) await this.recordMeal(value.id, value)
        }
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
      [this.plan, this.diary, this.foods, ...(this.diaryJournal?.stores ?? [])],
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
      [
        this.recipes,
        this.diary,
        this.foods,
        ...(this.diaryJournal?.stores ?? []),
      ],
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
      id: existing?.id ?? createRecordId(),
      name,
      localizedName: recipe.name,
      source: 'recipe',
      per100g,
    }
    const catalogEntry = {
      ...existing,
      ...food,
      signature,
      lastUsedAt: Date.now(),
    }
    await this.foods.put(catalogEntry)
    await this.diaryJournal?.recordFood(catalogEntry)
    const entry = {
      id: createRecordId(),
      day,
      slot,
      food,
      portionGrams,
      ...(planEntryId ? { planEntryId } : {}),
    }
    await this.diary.add(entry)
    await this.diaryJournal?.record(entry.id, entry)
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
    await this.db.transaction(
      'rw',
      [this.shopping, ...this.syncStores],
      async () => {
        const existing = await this.listShopping()
        const changes = mergeShopping(existing, items, () => createRecordId())
        await this.shopping.bulkPut(changes)
        if (this.diaryJournal) {
          const before = new Map(existing.map((item) => [item.id, item]))
          for (const value of changes) {
            if (!sameSyncValue(before.get(value.id), value))
              await this.recordShopping(value.id, value)
          }
        }
      },
    )
  }

  async checkShopping(id: string, checked: boolean) {
    await this.db.transaction(
      'rw',
      [this.shopping, ...this.syncStores],
      async () => {
        const previous = await this.shopping.get(id)
        if (!previous || previous.checked === checked) return
        const value = { ...previous, checked }
        await this.shopping.put(value)
        await this.recordShopping(id, value)
      },
    )
  }

  async removeShopping(id: string) {
    await this.db.transaction(
      'rw',
      [this.shopping, ...this.syncStores],
      async () => {
        if (!(await this.shopping.get(id))) return
        await this.shopping.delete(id)
        await this.recordShopping(id)
      },
    )
  }

  async clearShopping(checkedOnly: boolean) {
    await this.db.transaction(
      'rw',
      [this.shopping, ...this.syncStores],
      async () => {
        const target = checkedOnly
          ? this.shopping.filter(({ checked }) => checked)
          : this.shopping.toCollection()
        const ids = this.diaryJournal ? await target.primaryKeys() : []
        await target.delete()
        for (const id of ids) await this.recordShopping(id)
      },
    )
  }
}
