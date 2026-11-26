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
import { createRecordId } from '../../utils/record-id.ts'
import { reportDevelopmentError } from '../../utils/development-diagnostics.ts'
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
import {
  DiaryJournal,
  diarySyncStores,
  seedDiaryJournal,
  seedAccountJournal,
} from './diary-journal.ts'
import type { AccountScope } from '../supabase/sync-contract.ts'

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
    return new IndexedDbNutritionRepository(
      `pohudel-account:${project}:${id}`,
      { project, userId: id },
    )
  }

  private readonly db: Dexie
  private readonly settings: Table<SettingsRow, 'local'>
  private readonly preferences: Table<PreferencesRow, 'local'>
  private readonly foods: Table<FoodRow, string>
  private readonly entries: Table<DiaryEntry, string>
  private readonly weights: Table<WeightRecord, string>
  readonly planner: PlannerRepository
  readonly diaryJournal?: DiaryJournal

  constructor(name = 'pohudel', scope?: AccountScope) {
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
    if (scope) {
      this.db.version(4).stores(diarySyncStores).upgrade(seedDiaryJournal)
      this.db.version(5).stores({}).upgrade(seedAccountJournal)
      this.diaryJournal = new DiaryJournal(this.db, scope)
    }
    this.settings = this.db.table('settings')
    this.preferences = this.db.table('preferences')
    this.foods = this.db.table('foods')
    this.entries = this.db.table('entries')
    this.weights = this.db.table('weights')
    this.planner = new IndexedDbPlannerRepository(this.db, this.diaryJournal)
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

  async getProfileSetup() {
    return this.db.transaction(
      'r',
      [this.settings, ...this.syncStores],
      async () => {
        const settings = await this.getSettings()
        return {
          settings,
          needsSetup:
            !settings ||
            (!settings.profile &&
              !!(await this.diaryJournal?.guestNeedsSetup())),
        }
      },
    )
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
    await this.db.transaction(
      'rw',
      [this.settings, ...this.syncStores],
      async () => {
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
        await this.recordSettings()
        await this.diaryJournal?.finishGuestSetup()
      },
    )
  }

  async saveProfile(
    profile: UserProfile,
    expected?: ProfileSettings | null,
    selection?: GoalSelection,
  ) {
    let stage = 'validate'
    try {
      assertProfile(profile)
      stage = 'open-transaction'
      await this.db.transaction(
        'rw',
        [this.settings, this.weights, ...this.syncStores],
        async () => {
          stage = 'read-settings'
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
          stage = 'calculate-targets'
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
          stage = 'write-settings'
          await this.settings.put({
            id: 'local',
            profile,
            plan,
            ...(goal ? { goals: recordGoal(previous, goal, plan, day) } : {}),
          })
          if (previous?.profile?.weightKg !== profile.weightKg) {
            stage = 'write-weight'
            const current = await this.weights.get(day)
            await this.weights.put({
              ...current,
              day,
              weightKg: profile.weightKg,
            })
            stage = 'journal-weight'
            await this.recordWeight(day)
            await this.syncWeight(false)
          }
          stage = 'journal-settings'
          await this.recordSettings()
          await this.diaryJournal?.finishGuestSetup()
          stage = 'commit'
        },
      )
    } catch (issue) {
      reportDevelopmentError('storage.saveProfile', issue, {
        stage,
        accountDatabase: !!this.diaryJournal,
        localCommitted: false,
        syncQueued: false,
      })
      throw issue
    }
  }

  private get syncStores() {
    return this.diaryJournal?.stores ?? []
  }

  private async recordSettings() {
    if (!this.diaryJournal) return
    const value = await this.getSettings()
    if (value)
      await this.diaryJournal.recordChange({
        entity: 'settings',
        id: 'settings:local',
        kind: 'upsert',
        value,
      })
  }

  private async recordWeight(day: string) {
    if (!this.diaryJournal) return
    const id = 'weight:' + day
    const value = await this.weights.get(day)
    await this.diaryJournal.recordChange(
      value
        ? { entity: 'weight', id, kind: 'upsert', value }
        : { entity: 'weight', id, kind: 'delete' },
    )
  }

  private async touchFood(id: string, lastUsedAt: number) {
    if (!(await this.foods.update(id, { lastUsedAt }))) return
    const value = this.diaryJournal && (await this.foods.get(id))
    if (value) await this.diaryJournal?.recordFood(value)
  }

  listFoods(): Promise<Food[]> {
    return this.foods.toArray()
  }

  async setFavorite(foodId: string, favorite: boolean) {
    await this.db.transaction(
      'rw',
      [this.foods, ...this.syncStores],
      async () => {
        if (!(await this.foods.update(foodId, { favorite })))
          throw missingFood()
        const value = this.diaryJournal && (await this.foods.get(foodId))
        if (value) await this.diaryJournal?.recordFood(value)
      },
    )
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
    await this.db.transaction(
      'rw',
      [this.entries, this.foods, ...(this.diaryJournal?.stores ?? [])],
      async () => {
        const previous = id ? await this.entries.get(id) : undefined
        if (id && !previous)
          throw new DomainError(
            'errors.entryMissing',
            'This entry no longer exists.',
          )
        const food =
          'foodId' in input.food && previous?.food.id === input.food.foodId
            ? previous.food
            : await this.resolveFood(input.food)
        const entry = {
          ...previous,
          id: id ?? createRecordId(),
          day,
          slot,
          portionGrams,
          food,
        }
        await this.entries.put(entry)
        await this.diaryJournal?.record(entry.id, entry)
        if (previous?.food.id !== food.id)
          await this.touchFood(food.id, Date.now())
      },
    )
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

    return this.db.transaction(
      'rw',
      [this.entries, this.foods, ...(this.diaryJournal?.stores ?? [])],
      async () => {
        const sourceEntries = await this.listMeal(source)
        if (JSON.stringify(sourceEntries) !== JSON.stringify(preview)) {
          throw new DomainError(
            'errors.copyChanged',
            'The source meal changed.',
          )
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
            id: createRecordId(),
            copiedFrom: entry.id,
            planEntryId: undefined,
          }))
        if (copies.length) {
          await this.entries.bulkAdd(copies)
          for (const entry of copies)
            await this.diaryJournal?.record(entry.id, entry)
          const usedAt = Date.now()
          for (const id of new Set(copies.map(({ food }) => food.id))) {
            await this.touchFood(id, usedAt)
          }
        }
        return {
          added: copies.length,
          skipped: sourceEntries.length - copies.length,
        }
      },
    )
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
      id: createRecordId(),
      name,
      per100g: selection.per100g,
      source: 'custom',
    }
    await this.foods.add({ ...food, signature })
    return food
  }

  async deleteEntry(id: string) {
    if (!this.diaryJournal) {
      await this.entries.delete(id)
      return
    }
    const journal = this.diaryJournal
    await this.db.transaction(
      'rw',
      [this.entries, ...journal.stores],
      async () => {
        if (!(await this.entries.get(id))) return
        await this.entries.delete(id)
        await journal.record(id)
      },
    )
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
    await this.db.transaction(
      'rw',
      [this.settings, this.weights, ...this.syncStores],
      async () => {
        if (originalDay && !(await this.weights.get(originalDay))) {
          throw new DomainError(
            'errors.weightMissing',
            'This measurement is no longer available.',
          )
        }
        if (
          originalDay !== record.day &&
          (await this.weights.get(record.day))
        ) {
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
        await this.recordWeight(record.day)
        if (originalDay && originalDay !== record.day) {
          await this.weights.delete(originalDay)
          await this.recordWeight(originalDay)
        }
        await this.syncWeight()
      },
    )
  }

  async deleteWeight(day: string) {
    await this.db.transaction(
      'rw',
      [this.settings, this.weights, ...this.syncStores],
      async () => {
        if (!(await this.weights.get(day))) return
        await this.weights.delete(day)
        await this.recordWeight(day)
        await this.syncWeight()
      },
    )
  }

  private async syncWeight(queueSettings = true) {
    const latest = await this.weights.orderBy('day').last()
    const row = await this.settings.get('local')
    if (row?.profile && latest && latest.weightKg !== row.profile.weightKg) {
      await this.settings.update('local', {
        profile: { ...row.profile, weightKg: latest.weightKg },
      })
      if (queueSettings) await this.recordSettings()
    }
  }

  observe<T>(
    query: () => Promise<T>,
    onValue: (value: T) => void,
    onError: () => void,
  ) {
    const subscription = liveQuery(query).subscribe({
      next: onValue,
      error: (issue: unknown) => {
        reportDevelopmentError('storage.query', issue)
        onError()
      },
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
