import Dexie, { liveQuery } from 'dexie'
import type { Table } from 'dexie'
import type {
  DiaryEntry,
  DiaryEntryInput,
  Food,
  FoodSelection,
  Language,
  MealAddress,
  ProfileSettings,
  UserProfile,
  WeightRecord,
} from '../../types/nutrition.ts'
import type { PlanEntry } from '../../types/planner.ts'
import { assertDiaryDay, localDateKey } from '../../utils/local-date.ts'
import { DomainError } from '../../utils/DomainError.ts'
import { calculateNutritionPlan } from '../nutrition/calculator.ts'
import { assertDiaryEntry, isMealSlot } from '../nutrition/food.ts'
import { assertProfile, assertWeight } from '../nutrition/profile.ts'
import {
  goalMode,
  recordGoal,
  selectedPlan,
} from '../nutrition/goal-targets.ts'
import type { GoalSelection } from '../nutrition/goal-targets.ts'
import { starterRecipes } from '../planner/starter-recipes.ts'
import { IndexedDbPlannerRepository } from './indexeddb-planner.ts'
import type { PlannerRepository } from './planner-repository.ts'
import type { NutritionRepository } from './repository.ts'
import { starterFoods } from './starter-foods.ts'

type SettingsRow = ProfileSettings & { id: 'local' }
type FoodRow = Food & { signature?: string }
type PreferencesRow = { id: 'local'; language: Language }

function snapshotFood({
  id,
  name,
  per100g,
  source,
  localizedName,
}: Food): Food {
  return {
    id,
    name,
    per100g,
    source,
    ...(localizedName ? { localizedName } : {}),
  }
}

function missingFood() {
  return new DomainError(
    'errors.foodMissing',
    'This food is unavailable. Choose another food or enter it manually.',
  )
}

export class IndexedDbNutritionRepository implements NutritionRepository {
  static forAccount(id: string, project: string) {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))
      throw new Error('Invalid account ID')
    return new IndexedDbNutritionRepository(`pohudel-account:${project}:${id}`)
  }

  private readonly db: Dexie
  private readonly settings: Table<SettingsRow, 'local'>
  private readonly preferences: Table<PreferencesRow, 'local'>
  private readonly foods: Table<FoodRow, string>
  private readonly entries: Table<DiaryEntry, string>
  private readonly weights: Table<WeightRecord, string>
  readonly planner: PlannerRepository

  constructor(name = 'pohudel') {
    this.db = new Dexie(name)
    this.db.version(1).stores({
      settings: 'id',
      foods: 'id, &signature',
      entries: 'id, day',
      weights: 'day',
    })
    this.db
      .version(2)
      .stores({ preferences: 'id', entries: 'id, day, [day+slot]' })
      .upgrade(async (tx) => {
        const entries: Table<DiaryEntry, string> = tx.table('entries')
        const foods: Table<FoodRow, string> = tx.table('foods')
        const recentByFood = new Map<string, number>()
        await entries.each(({ day, food }) => {
          const date = Date.parse(day)
          if (Number.isFinite(date))
            recentByFood.set(
              food.id,
              Math.max(date, recentByFood.get(food.id) ?? -Infinity),
            )
        })
        await foods.toCollection().modify((food) => {
          const lastUsedAt = recentByFood.get(food.id)
          if (lastUsedAt !== undefined) food.lastUsedAt = lastUsedAt
        })
      })
    this.db
      .version(3)
      .stores({
        entries: 'id, day, [day+slot], &planEntryId',
        recipes: 'id',
        mealPlan: 'id, day',
        plannerSettings: 'id',
        shopping: 'id',
      })
      .upgrade((tx) => tx.table('recipes').bulkAdd(starterRecipes))
    this.settings = this.db.table('settings')
    this.preferences = this.db.table('preferences')
    this.foods = this.db.table('foods')
    this.entries = this.db.table('entries')
    this.weights = this.db.table('weights')
    this.planner = new IndexedDbPlannerRepository(this.db)
    this.db.on('populate', async () => {
      await this.foods.bulkAdd(starterFoods)
      await this.db.table('recipes').bulkAdd(starterRecipes)
    })
  }

  async getSettings() {
    const row = await this.settings.get('local')
    return (
      row && {
        profile: row.profile,
        plan: row.plan,
        ...(row.goals ? { goals: row.goals } : {}),
      }
    )
  }

  async restoreSettings(settings: ProfileSettings) {
    return this.db.transaction('rw', this.settings, async () => {
      if (await this.settings.get('local')) return false
      await this.settings.add({ ...settings, id: 'local' })
      return true
    })
  }

  async exportData() {
    const tables = this.db.tables
    return await this.db.transaction('r', tables, async () => ({
      schema: 'pohudel-data',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: (await this.getSettings()) ?? null,
      preferences: (await this.preferences.get('local')) ?? null,
      foods: await this.foods.toArray(),
      diary: await this.entries.toArray(),
      weights: await this.weights.toArray(),
      recipes: await this.planner.listRecipes(),
      mealPlan: await this.db.table<PlanEntry>('mealPlan').toArray(),
      plannerPreferences: await this.planner.getPreferences(),
      shopping: await this.planner.listShopping(),
    }))
  }

  async getLanguage() {
    return (await this.preferences.get('local'))?.language
  }

  async setLanguage(language: Language) {
    if (language !== 'en' && language !== 'ru')
      throw new Error('Unsupported language')
    await this.preferences.put({ id: 'local', language })
  }

  async saveGoalSelection(
    selection: GoalSelection,
    expected?: ProfileSettings,
  ) {
    await this.db.transaction('rw', this.settings, async () => {
      const previous = await this.getSettings()
      if (JSON.stringify(previous) !== JSON.stringify(expected))
        throw new DomainError(
          'errors.profileChanged',
          'The profile changed in another view.',
        )
      const profile = previous?.profile ?? null
      const plan = selectedPlan(profile, selection)
      await this.settings.put({
        id: 'local',
        profile,
        plan,
        goals: recordGoal(previous, selection, plan, localDateKey()),
      })
    })
  }

  async saveProfile(
    profile: UserProfile,
    expected?: ProfileSettings | null,
    selection?: GoalSelection,
  ) {
    assertProfile(profile)
    await this.db.transaction('rw', [this.settings, this.weights], async () => {
      const previous = await this.getSettings()
      if (
        expected !== undefined &&
        JSON.stringify(previous ?? null) !== JSON.stringify(expected)
      ) {
        throw new DomainError(
          'errors.profileChanged',
          'The profile changed in another view.',
        )
      }
      const day = localDateKey()
      const goal =
        selection ??
        (previous?.goals && {
          mode: goalMode(previous),
          custom: previous.goals.custom,
        })
      const plan = goal
        ? selectedPlan(profile, goal)
        : calculateNutritionPlan(profile)
      await this.settings.put({
        id: 'local',
        profile,
        plan,
        ...(goal ? { goals: recordGoal(previous, goal, plan, day) } : {}),
      })
      if (previous?.profile?.weightKg !== profile.weightKg) {
        const current = await this.weights.get(day)
        await this.weights.put({ ...current, day, weightKg: profile.weightKg })
        await this.syncWeight()
      }
    })
  }

  listFoods(): Promise<Food[]> {
    return this.foods.toArray()
  }

  async setFavorite(foodId: string, favorite: boolean) {
    if (!(await this.foods.update(foodId, { favorite }))) throw missingFood()
  }

  listDiary(day: string) {
    return this.entries.where('day').equals(day).toArray()
  }

  listDiaryRange(from: string, to: string) {
    return this.entries.where('day').between(from, to, true, true).toArray()
  }

  listMeal({ day, slot }: MealAddress) {
    return this.entries.where('[day+slot]').equals([day, slot]).toArray()
  }

  async saveEntry(input: DiaryEntryInput, id?: string) {
    assertDiaryEntry(input)
    const { day, slot, portionGrams } = input
    await this.db.transaction('rw', [this.entries, this.foods], async () => {
      const previous = id ? await this.entries.get(id) : undefined
      if (id && !previous)
        throw new DomainError(
          'errors.entryMissing',
          'This entry no longer exists.',
        )
      const food = await this.resolveFood(input.food)
      await this.entries.put({
        ...previous,
        id: id ?? crypto.randomUUID(),
        day,
        slot,
        portionGrams,
        food,
      })
      if (previous?.food.id !== food.id)
        await this.foods.update(food.id, { lastUsedAt: Date.now() })
    })
  }

  async copyMeal(
    source: MealAddress,
    destination: MealAddress,
    preview: readonly DiaryEntry[],
  ) {
    for (const address of [source, destination]) {
      assertDiaryDay(address.day)
      if (!isMealSlot(address.slot))
        throw new DomainError('errors.meal', 'Select a meal.')
    }
    if (source.day === destination.day && source.slot === destination.slot) {
      throw new DomainError(
        'errors.copySame',
        'Choose a different destination.',
      )
    }

    return this.db.transaction('rw', [this.entries, this.foods], async () => {
      const sourceEntries = await this.listMeal(source)
      if (JSON.stringify(sourceEntries) !== JSON.stringify(preview)) {
        throw new DomainError('errors.copyChanged', 'The source meal changed.')
      }
      const destinationEntries = await this.listMeal(destination)
      const copiedIds = new Set(
        destinationEntries.map((entry) => entry.copiedFrom),
      )
      const copies = sourceEntries
        .filter(({ id }) => !copiedIds.has(id))
        .map((entry) => ({
          ...entry,
          ...destination,
          id: crypto.randomUUID(),
          copiedFrom: entry.id,
          planEntryId: undefined,
        }))
      if (copies.length) {
        await this.entries.bulkAdd(copies)
        const usedAt = Date.now()
        for (const id of new Set(copies.map(({ food }) => food.id))) {
          await this.foods.update(id, { lastUsedAt: usedAt })
        }
      }
      return {
        added: copies.length,
        skipped: sourceEntries.length - copies.length,
      }
    })
  }

  private async resolveFood(selection: FoodSelection): Promise<Food> {
    if ('foodId' in selection) {
      const food = await this.foods.get(selection.foodId)
      if (!food) throw missingFood()
      return snapshotFood(food)
    }
    const name = selection.name.trim()
    const { calories, proteinGrams, fatGrams, carbohydrateGrams } =
      selection.per100g
    const signature = JSON.stringify([
      name.toLowerCase(),
      calories,
      proteinGrams,
      fatGrams,
      carbohydrateGrams,
    ])
    const existing = await this.foods
      .where('signature')
      .equals(signature)
      .first()
    if (existing) return snapshotFood(existing)

    const food: Food = {
      id: crypto.randomUUID(),
      name,
      per100g: selection.per100g,
      source: 'custom',
    }
    await this.foods.add({ ...food, signature })
    return food
  }

  async deleteEntry(id: string) {
    await this.entries.delete(id)
  }

  listWeights() {
    return this.weights.orderBy('day').reverse().toArray()
  }

  async saveWeight(record: WeightRecord, originalDay?: string) {
    assertDiaryDay(record.day)
    assertWeight(record.weightKg)
    const note = record.note?.trim()
    if (note && note.length > 140)
      throw new DomainError(
        'errors.weightNote',
        'Keep the note to 140 characters.',
      )
    await this.db.transaction('rw', [this.settings, this.weights], async () => {
      if (originalDay && !(await this.weights.get(originalDay))) {
        throw new DomainError(
          'errors.weightMissing',
          'This measurement is no longer available.',
        )
      }
      if (originalDay !== record.day && (await this.weights.get(record.day))) {
        throw new DomainError(
          'errors.weightExists',
          'A measurement already exists for this date.',
        )
      }
      await this.weights.put({
        day: record.day,
        weightKg: record.weightKg,
        ...(note ? { note } : {}),
      })
      if (originalDay && originalDay !== record.day)
        await this.weights.delete(originalDay)
      await this.syncWeight()
    })
  }

  async deleteWeight(day: string) {
    await this.db.transaction('rw', [this.settings, this.weights], async () => {
      await this.weights.delete(day)
      await this.syncWeight()
    })
  }

  private async syncWeight() {
    const latest = await this.weights.orderBy('day').last()
    const row = await this.settings.get('local')
    if (row?.profile && latest && latest.weightKg !== row.profile.weightKg) {
      await this.settings.update('local', {
        profile: { ...row.profile, weightKg: latest.weightKg },
      })
    }
  }

  observe<T>(
    query: () => Promise<T>,
    onValue: (value: T) => void,
    onError: () => void,
  ) {
    const subscription = liveQuery(query).subscribe({
      next: onValue,
      error: onError,
    })
    return () => subscription.unsubscribe()
  }

  close() {
    this.db.close()
  }
  deleteDatabase() {
    return this.db.delete()
  }
}

export const nutritionRepository = new IndexedDbNutritionRepository()
