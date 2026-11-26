import Dexie, { liveQuery } from 'dexie'
import { SyncLockBusy, withSyncLock } from '../supabase/sync-browser.ts'
import { createRecordId } from '../../utils/record-id.ts'
import type { Table, Transaction } from 'dexie'
import type { DiaryEntry } from '../../types/nutrition.ts'
import { sameDiary } from '../nutrition/diary-snapshot.ts'
import type {
  AccountScope,
  EntityVersion,
  ChangePage,
  PendingMutation,
  RemoteRecord,
  SyncJournal,
} from '../supabase/sync-contract.ts'

import {
  compareRevision,
  hasConfiguredSettings,
  mergeGoalHistory,
  samePlannedMeal,
  sameRecipe,
  sameSettings,
  sameSyncValue,
} from '../supabase/settings-sync-version.ts'
import type {
  ProfileSettings,
  WeightRecord,
  Food,
} from '../../types/nutrition.ts'
import type {
  PlanEntry,
  PlannerPreferences,
  Recipe,
  ShoppingItem,
} from '../../types/planner.ts'
import { defaultPreferences } from '../planner/planning.ts'

type Supported =
  | 'diary'
  | 'settings'
  | 'weight'
  | 'food'
  | 'recipe'
  | 'plannedMeal'
  | 'plannerPreferences'
  | 'shoppingItem'
type AccountRemote = Extract<RemoteRecord, { entity: Supported }>
type AccountChange = Extract<EntityVersion, { entity: Supported }>
type AccountMutation = Extract<PendingMutation, { entity: Supported }>
type QueueItem = AccountMutation & {
  seq?: number
  state: 'pending' | 'blocked' | 'conflict'
  issue?: 'permission' | 'validation' | 'retry-limit'
  remote?: AccountRemote
}

type ImportProgress = {
  awaiting: string[]
  confirmed: number
  skipped: number
}
type Meta = {
  id: 'diary'
  cursor: string | null
  lastSuccess?: number
  guestImport?: ImportProgress
  guestDeferred?: boolean
  guestSetupPending?: boolean
  lease?: { owner: string; expiresAt: number }
}
type Base = { id: string; revision: string; deleted?: boolean }
export type DiarySyncSnapshot = {
  count: number
  blocked: number
  issue?: QueueItem['issue']
  conflicts: {
    id: string
    local: AccountChange | null
    remote: AccountRemote
  }[]
  retryAt?: number
  initialized: boolean
  lastSuccess?: number
  cloudHasData: boolean
  guestDeferred: boolean
  guestImport?: {
    remaining: number
    confirmed: number
    skipped: number
    issues: number
  }
}

export const diarySyncStores = {
  syncDiaryQueue: '++seq, &operationId, id, remote.id',
  syncDiaryBase: 'id',
  syncDiaryMeta: 'id',
}

function operation(
  change: AccountChange,
  baseRevision: string | null,
): QueueItem {
  return {
    ...change,
    baseRevision,
    operationId: createRecordId(),
    createdAt: Date.now(),
    attempts: 0,
    retryAt: 0,
    state: 'pending',
  }
}

function diaryChange(id: string, entry?: DiaryEntry): AccountChange {
  return entry
    ? { entity: 'diary', id, kind: 'upsert', value: entry }
    : { entity: 'diary', id, kind: 'delete' }
}

function accountChange(record: EntityVersion): record is AccountChange {
  return record.entity !== 'preferences'
}

function sameEntry(local: AccountChange, remote: AccountRemote) {
  if (local.entity !== remote.entity || local.kind !== remote.kind) return false
  if (local.kind === 'delete' || remote.kind === 'delete') return true
  if (local.entity === 'diary' && remote.entity === 'diary')
    return sameDiary(local.value, remote.value)
  if (local.entity === 'settings' && remote.entity === 'settings')
    return sameSettings(local.value, remote.value)
  if (local.entity === 'recipe' && remote.entity === 'recipe')
    return sameRecipe(local.value, remote.value)
  if (local.entity === 'plannedMeal' && remote.entity === 'plannedMeal')
    return samePlannedMeal(local.value, remote.value)
  return sameSyncValue(local.value, remote.value)
}

type SettingsRow = ProfileSettings & { id: 'local' }
type FoodRow = Food & { signature?: string }
type PlannerRow = PlannerPreferences & { id: 'local' }

function settingsValue({ profile, plan, goals }: SettingsRow): ProfileSettings {
  return { profile, plan, ...(goals ? { goals } : {}) }
}

export async function seedDiaryJournal(tx: Transaction) {
  const entries: Table<DiaryEntry, string> = tx.table('entries')
  const queue: Table<QueueItem, number> = tx.table('syncDiaryQueue')
  const records = await entries.toArray()
  await queue.bulkAdd(
    records.map((entry) => operation(diaryChange(entry.id, entry), null)),
  )
}

export async function seedAccountJournal(tx: Transaction) {
  const queue: Table<QueueItem, number> = tx.table('syncDiaryQueue')
  const settings: SettingsRow | undefined = await tx
    .table('settings')
    .get('local')
  const weights: WeightRecord[] = await tx.table('weights').toArray()
  const foods: FoodRow[] = await tx.table('foods').toArray()
  if (settings && hasConfiguredSettings(settings))
    await queue.add(
      operation(
        {
          entity: 'settings',
          kind: 'upsert',
          id: 'settings:local',
          value: settingsValue(settings),
        },
        null,
      ),
    )
  await queue.bulkAdd(
    weights.map((value) =>
      operation(
        { entity: 'weight', kind: 'upsert', id: 'weight:' + value.day, value },
        null,
      ),
    ),
  )
  await queue.bulkAdd(
    foods
      .filter((food) => food.source !== 'usda' || food.favorite)
      .map((value) =>
        operation(
          {
            entity: 'food',
            kind: 'upsert',
            id: 'food:' + value.id,
            value: { ...value, favorite: value.favorite ?? false },
          },
          null,
        ),
      ),
  )
  const recipes: Recipe[] = await tx.table('recipes').toArray()
  const meals: PlanEntry[] = await tx.table('mealPlan').toArray()
  const shopping: ShoppingItem[] = await tx.table('shopping').toArray()
  const planner: PlannerRow | undefined = await tx
    .table('plannerSettings')
    .get('local')
  await queue.bulkAdd(
    recipes
      .filter((value) => value.origin === 'custom' || value.favorite)
      .map((value) =>
        operation(
          { entity: 'recipe', kind: 'upsert', id: 'recipe:' + value.id, value },
          null,
        ),
      ),
  )
  await queue.bulkAdd(
    meals.map((value) =>
      operation(
        {
          entity: 'plannedMeal',
          kind: 'upsert',
          id: 'plannedMeal:' + value.id,
          value,
        },
        null,
      ),
    ),
  )
  await queue.bulkAdd(
    shopping.map((value) =>
      operation(
        {
          entity: 'shoppingItem',
          kind: 'upsert',
          id: 'shoppingItem:' + value.id,
          value,
        },
        null,
      ),
    ),
  )
  if (planner) {
    const { id, ...value } = planner
    await queue.add(
      operation(
        {
          entity: 'plannerPreferences',
          kind: 'upsert',
          id: 'plannerPreferences:' + id,
          value,
        },
        null,
      ),
    )
  }
  // Re-scan all streams with the new cursor format and keep diary revisions and queued edits.
  const meta: Meta | undefined = await tx.table('syncDiaryMeta').get('diary')
  if (meta)
    await tx
      .table('syncDiaryMeta')
      .put({ ...meta, cursor: null, lastSuccess: undefined })
}

export class DiaryJournal implements SyncJournal {
  readonly scope: AccountScope
  private readonly db: Dexie
  private readonly entries: Table<DiaryEntry, string>
  private readonly settings: Table<SettingsRow, 'local'>
  private readonly weights: Table<WeightRecord, string>
  private readonly foods: Table<FoodRow, string>
  private readonly recipes: Table<Recipe, string>
  private readonly meals: Table<PlanEntry, string>
  private readonly planner: Table<PlannerRow, 'local'>
  private readonly shopping: Table<ShoppingItem, string>
  private readonly queue: Table<QueueItem, number>
  private readonly base: Table<Base, string>
  private readonly meta: Table<Meta, string>

  constructor(db: Dexie, scope: AccountScope) {
    this.db = db
    this.scope = scope
    this.entries = db.table('entries')
    this.settings = db.table('settings')
    this.weights = db.table('weights')
    this.foods = db.table('foods')
    this.recipes = db.table('recipes')
    this.meals = db.table('mealPlan')
    this.planner = db.table('plannerSettings')
    this.shopping = db.table('shopping')
    this.queue = db.table('syncDiaryQueue')
    this.base = db.table('syncDiaryBase')
    this.meta = db.table('syncDiaryMeta')
  }

  get stores() {
    return [this.queue, this.base, this.meta]
  }

  async record(id: string, entry?: DiaryEntry) {
    return this.recordChange(diaryChange(id, entry))
  }

  recordFood(value: FoodRow) {
    return this.recordChange({
      entity: 'food',
      id: 'food:' + value.id,
      kind: 'upsert',
      value: { ...value, favorite: value.favorite ?? false },
    })
  }

  async recordChange(change: AccountChange) {
    if (Dexie.currentTransaction?.db !== this.db)
      throw new Error('Diary journal requires a local write transaction')
    const base = await this.base.get(change.id)
    await this.queue.add({
      ...operation(change, base?.revision ?? null),
      ...(change.kind === 'upsert' && base?.deleted ? { restore: true } : {}),
    })
  }

  async exclusive<T>(
    signal: AbortSignal,
    work: (checkLease?: () => void) => Promise<T>,
  ) {
    if (globalThis.navigator?.locks)
      return withSyncLock(
        navigator.locks,
        this.db.name + ':diary-sync',
        signal,
        work,
      )
    // Web Locks are unavailable on HTTP LAN. Use the account's IndexedDB
    // transaction to grant one tab a bounded lease, longer than a sync cycle.
    signal.throwIfAborted()
    const owner = createRecordId()
    const expiresAt = await this.db.transaction('rw', this.meta, async () => {
      const meta = await this.meta.get('diary')
      signal.throwIfAborted()
      const now = Date.now()
      if (meta?.lease && meta.lease.expiresAt > now) throw new SyncLockBusy()
      const expiresAt = now + 30_000
      await this.meta.put({
        ...meta,
        id: 'diary',
        cursor: meta?.cursor ?? null,
        lease: { owner, expiresAt },
      })
      return expiresAt
    })
    const check = () => {
      signal.throwIfAborted()
      if (Date.now() >= expiresAt) throw new SyncLockBusy('Sync lease expired')
    }
    try {
      check()
      return await work(check)
    } finally {
      await this.db.transaction('rw', this.meta, async () => {
        const meta = await this.meta.get('diary')
        if (meta?.lease?.owner === owner)
          await this.meta.put({ ...meta, lease: undefined })
      })
    }
  }

  private async heads() {
    const items = await this.queue.toArray()
    const first = new Map<string, QueueItem>()
    for (const item of items) {
      if (!first.has(item.id)) first.set(item.id, item)
    }
    return [...first.values()]
  }

  async pending(now: number, limit: number) {
    return this.db.transaction('r', [this.queue, this.meta], async () => {
      const cursor = await this.checkpoint()
      if (cursor === null || cursor.startsWith('key:')) return []
      return (await this.heads())
        .filter((item) => item.state === 'pending' && item.retryAt <= now)
        .slice(0, limit)
    })
  }

  private byOperation(operationId: string) {
    return this.queue.get({ operationId })
  }

  private head(id: string) {
    return this.queue.where('id').equals(id).first()
  }

  private async accept(item: QueueItem, revision: string) {
    await this.queue.delete(item.seq!)
    await this.base.put({
      id: item.id,
      revision,
      deleted: item.kind === 'delete',
    })
    const next = await this.head(item.id)
    if (next)
      await this.queue.update(next.seq!, {
        baseRevision: revision,
        restore: next.kind === 'upsert' && item.kind === 'delete',
      })
    await this.finishGuestImport(item.id, 'confirmed')
  }

  private async finishGuestImport(
    id: string,
    outcome: 'confirmed' | 'skipped',
  ) {
    const meta = await this.meta.get('diary')
    const progress = meta?.guestImport
    if (!meta || !progress?.awaiting.includes(id)) return
    await this.meta.put({
      ...meta,
      guestImport: {
        ...progress,
        awaiting: progress.awaiting.filter((key) => key !== id),
        [outcome]: progress[outcome] + 1,
      },
    })
  }

  async confirm(operationId: string, revision: string) {
    await this.db.transaction(
      'rw',
      [this.queue, this.base, this.meta],
      async () => {
        const row = await this.byOperation(operationId)
        if (row?.state === 'pending') await this.accept(row, revision)
      },
    )
  }

  private async changeOperation(
    operationId: string,
    changes: Partial<QueueItem>,
  ) {
    await this.db.transaction('rw', this.queue, async () => {
      const row = await this.byOperation(operationId)
      if (row?.state === 'pending') await this.queue.update(row.seq!, changes)
    })
  }

  postpone(operationId: string, attempts: number, retryAt: number) {
    return this.changeOperation(operationId, { attempts, retryAt })
  }

  block(operationId: string, issue: NonNullable<QueueItem['issue']>) {
    return this.changeOperation(operationId, { issue, state: 'blocked' })
  }

  async preserveConflict(operationId: string, remote: RemoteRecord) {
    if (!accountChange(remote)) throw new Error('Unexpected sync entity')
    await this.changeOperation(operationId, { remote, state: 'conflict' })
  }

  async checkpoint() {
    return (await this.meta.get('diary'))?.cursor ?? null
  }

  private async applyRecord(remote: AccountRemote) {
    const previous = await this.base.get(remote.id)
    if (previous && compareRevision(previous.revision, remote.revision) >= 0)
      return
    const dependencies = await this.queue
      .where('remote.id')
      .equals(remote.id)
      .toArray()
    const alternate = dependencies.find(
      (item) => item.id !== remote.id && item.state === 'conflict',
    )
    if (alternate?.remote) {
      if (compareRevision(alternate.remote.revision, remote.revision) < 0)
        await this.queue.update(alternate.seq!, { remote })
      return
    }
    const head = await this.head(remote.id)
    if (head) {
      if (
        head.remote &&
        compareRevision(head.remote.revision, remote.revision) >= 0
      )
        return
      if (head.state !== 'conflict' && sameEntry(head, remote)) {
        await this.accept(head, remote.revision)
      } else {
        await this.queue.update(head.seq!, { state: 'conflict', remote })
      }
      return
    }
    if (remote.entity !== 'diary') {
      if ((await this.writeEntity(remote)) === false) return
      await this.base.put({
        id: remote.id,
        revision: remote.revision,
        deleted: remote.kind === 'delete',
      })
      return
    }
    if (remote.kind === 'delete') {
      await this.entries.delete(remote.id)
    } else {
      const planEntryId = remote.value.planEntryId
      if (planEntryId) {
        const other = await this.entries.get({ planEntryId })
        if (other && other.id !== remote.id) {
          const pending = await this.head(other.id)
          if (pending) {
            await this.queue.update(pending.seq!, { state: 'conflict', remote })
            return
          }
          // The server allows just one active diary entry for a planned meal.
          await this.entries.delete(other.id)
        }
      }
      await this.entries.put(remote.value)
    }
    await this.base.put({
      id: remote.id,
      revision: remote.revision,
      deleted: remote.kind === 'delete',
    })
  }

  private get records() {
    return [
      this.entries,
      this.settings,
      this.weights,
      this.foods,
      this.recipes,
      this.meals,
      this.planner,
      this.shopping,
    ]
  }

  private async readEntity({
    entity,
    id,
  }: AccountChange): Promise<AccountChange | null> {
    const key = id.slice(entity.length + 1)
    if (entity === 'recipe') {
      const value = await this.recipes.get(key)
      return value ? { entity, id, kind: 'upsert', value } : null
    }
    if (entity === 'plannedMeal') {
      const value = await this.meals.get(key)
      return value ? { entity, id, kind: 'upsert', value } : null
    }
    if (entity === 'shoppingItem') {
      const value = await this.shopping.get(key)
      return value ? { entity, id, kind: 'upsert', value } : null
    }
    if (entity === 'plannerPreferences') {
      const planner = await this.planner.get('local')
      if (!planner) return null
      const { id: unused, ...value } = planner
      void unused
      return { entity, id, kind: 'upsert', value }
    }
    if (entity === 'settings') {
      const value = await this.settings.get('local')
      return value
        ? { entity, id, kind: 'upsert', value: settingsValue(value) }
        : null
    }
    if (entity === 'weight') {
      const value = await this.weights.get(id.slice('weight:'.length))
      return value ? { entity, id, kind: 'upsert', value } : null
    }
    if (entity === 'food') {
      const value = await this.foods.get(id.slice('food:'.length))
      return value
        ? {
            entity,
            id,
            kind: 'upsert',
            value: { ...value, favorite: value.favorite ?? false },
          }
        : null
    }
    const value = await this.entries.get(id)
    return value ? { entity, id, kind: 'upsert', value } : null
  }

  private async writeEntity(
    remote: Exclude<AccountRemote, { entity: 'diary' }>,
  ) {
    const key = remote.id.slice(remote.entity.length + 1)
    if (remote.entity === 'recipe') {
      if (remote.kind === 'delete') await this.recipes.delete(key)
      else {
        const local = await this.recipes.get(key)
        const photo =
          remote.value.photo ??
          (local?.photo?.kind === 'upload' ? local.photo : undefined)
        await this.recipes.put({ ...remote.value, ...(photo ? { photo } : {}) })
      }
      return
    }
    if (remote.entity === 'plannedMeal') {
      if (remote.kind === 'delete') await this.meals.delete(key)
      else await this.meals.put(remote.value)
      return
    }
    if (remote.entity === 'shoppingItem') {
      if (remote.kind === 'delete') await this.shopping.delete(key)
      else await this.shopping.put(remote.value)
      return
    }
    if (remote.entity === 'plannerPreferences') {
      if (remote.kind === 'delete') await this.planner.delete('local')
      else await this.planner.put({ ...remote.value, id: 'local' })
      return
    }
    if (remote.entity === 'settings') {
      // An empty cloud account never clears local settings.
      if (remote.kind === 'upsert')
        await this.settings.put({ ...remote.value, id: 'local' })
      return
    }
    if (remote.entity === 'weight') {
      if (remote.kind === 'delete')
        await this.weights.delete(remote.id.slice('weight:'.length))
      else await this.weights.put(remote.value)
      return
    }
    if (remote.kind === 'delete') {
      const id = remote.id.slice('food:'.length)
      const local = await this.foods.get(id)
      if (local?.source === 'usda')
        await this.foods.update(id, { favorite: false, lastUsedAt: undefined })
      else await this.foods.delete(id)
    } else {
      const food = remote.value
      const duplicate = food.signature
        ? await this.foods.get({ signature: food.signature })
        : undefined
      if (duplicate && duplicate.id !== food.id) {
        const pending = await this.head('food:' + duplicate.id)
        if (pending) {
          await this.queue.update(pending.seq!, { state: 'conflict', remote })
          return false
        }
        await this.foods.delete(duplicate.id)
      }
      await this.foods.put(food)
    }
  }

  async applyPage(page: ChangePage, expectedCursor?: string | null) {
    await this.db.transaction(
      'rw',
      [...this.records, ...this.stores],
      async () => {
        const previous = await this.meta.get('diary')
        if (
          expectedCursor !== undefined &&
          (previous?.cursor ?? null) !== expectedCursor
        )
          throw new SyncLockBusy('Cloud checkpoint advanced in another tab')
        for (const remote of page.records) {
          if (!accountChange(remote)) throw new Error('Unexpected sync entity')
          await this.applyRecord(remote)
        }
        await this.meta.put({ ...previous, id: 'diary', cursor: page.cursor })
      },
    )
  }

  async markSuccess() {
    return this.db.transaction('rw', this.meta, async () => {
      const previous = await this.meta.get('diary')
      await this.meta.put({
        ...previous,
        id: 'diary',
        cursor: previous?.cursor ?? null,
        lastSuccess: Date.now(),
      })
    })
  }

  async deferGuestImport() {
    await this.db.transaction('rw', this.meta, async () => {
      const previous = await this.meta.get('diary')
      await this.meta.put({
        ...previous,
        id: 'diary',
        cursor: previous?.cursor ?? null,
        guestDeferred: true,
      })
    })
  }

  async guestNeedsSetup() {
    return (await this.meta.get('diary'))?.guestSetupPending ?? false
  }

  async finishGuestSetup() {
    const meta = await this.meta.get('diary')
    if (meta?.guestSetupPending)
      await this.meta.put({ ...meta, guestSetupPending: false })
  }

  async resolve(
    id: string,
    revision: string,
    remoteId: string,
    choice: 'local' | 'cloud',
  ) {
    return this.db.transaction(
      'rw',
      [...this.records, ...this.stores],
      async () => {
        const head = await this.head(id)
        const remote = head?.remote
        if (
          head?.state !== 'conflict' ||
          !remote ||
          remote.revision !== revision ||
          remote.id !== remoteId
        )
          return false
        if (choice === 'local' && remote.id !== id) return false
        const local = await this.readEntity({
          entity: remote.entity,
          id,
          kind: 'delete',
        })
        await this.queue.where('id').equals(id).delete()
        if (choice === 'cloud') {
          if (remote.id !== id) {
            if (remote.entity === 'diary') await this.entries.delete(id)
            if (remote.entity === 'food')
              await this.foods.delete(id.slice('food:'.length))
          }
          // The conflict holds the remote revision even when its change-feed page was already committed.
          await this.base.delete(remote.id)
          await this.applyRecord(remote)
          if (
            remote.entity === 'settings' &&
            remote.kind === 'upsert' &&
            local?.entity === 'settings' &&
            local.kind === 'upsert'
          ) {
            const value = {
              ...mergeGoalHistory(remote.value, local.value),
              profile: remote.value.profile,
            }
            if (!sameSettings(value, remote.value)) {
              await this.settings.put({ ...value, id: 'local' })
              await this.recordChange({
                entity: 'settings',
                id,
                kind: 'upsert',
                value,
              })
            }
          }
          if (!(await this.head(id)))
            await this.finishGuestImport(id, 'skipped')
        } else {
          await this.base.put({
            id,
            revision,
            deleted: remote.kind === 'delete',
          })
          if (local || remote.kind !== 'delete') {
            let selected = local
            if (
              local?.entity === 'settings' &&
              local.kind === 'upsert' &&
              remote.entity === 'settings' &&
              remote.kind === 'upsert'
            ) {
              const value = mergeGoalHistory(local.value, remote.value)
              selected = { ...local, value }
              await this.settings.put({ ...value, id: 'local' })
            }
            await this.queue.add({
              ...operation(
                selected ?? { entity: remote.entity, id, kind: 'delete' },
                revision,
              ),
              restore: !!local && remote.kind === 'delete',
            })
          }
        }
        return true
      },
    )
  }

  async importGuest(
    entries: readonly DiaryEntry[],
    signal: AbortSignal,
    extra?: {
      settings: ProfileSettings | null
      weights: WeightRecord[]
      foods: FoodRow[]
      recipes?: Recipe[]
      mealPlan?: PlanEntry[]
      plannerPreferences?: PlannerPreferences
      shopping?: ShoppingItem[]
    },
  ) {
    return this.db.transaction(
      'rw',
      [...this.records, ...this.stores],
      async () => {
        const cursor = await this.checkpoint()
        if (!cursor || cursor.startsWith('key:'))
          throw new Error('Initial download is required')
        let imported = 0
        let guestSetupPending = false
        const awaiting: string[] = []
        let offered = entries.length
        if (extra) {
          const local = await this.settings.get('local')
          const settings = extra.settings
          if (settings && hasConfiguredSettings(settings)) {
            offered++
            if (
              (!local || !hasConfiguredSettings(local)) &&
              !(await this.base.get('settings:local')) &&
              !(await this.head('settings:local'))
            ) {
              await this.settings.put({ ...settings, id: 'local' })
              await this.recordChange({
                entity: 'settings',
                id: 'settings:local',
                kind: 'upsert',
                value: settings,
              })
              awaiting.push('settings:local')
              guestSetupPending = !local && !settings.profile
              imported++
            }
          }
          for (const value of extra.weights) {
            signal.throwIfAborted()
            offered++
            const id = 'weight:' + value.day
            if (
              (await this.weights.get(value.day)) ||
              (await this.base.get(id)) ||
              (await this.head(id))
            )
              continue
            await this.weights.add(value)
            await this.recordChange({
              entity: 'weight',
              id,
              kind: 'upsert',
              value,
            })
            awaiting.push(id)
            imported++
          }
          for (const value of extra.foods) {
            signal.throwIfAborted()
            if (
              value.source === 'usda' &&
              !value.favorite &&
              value.lastUsedAt === undefined
            )
              continue
            offered++
            const localFood = await this.foods.get(value.id)
            const id = 'food:' + value.id
            if (
              (localFood &&
                (localFood.source !== 'usda' ||
                  localFood.favorite ||
                  localFood.lastUsedAt !== undefined)) ||
              (await this.base.get(id)) ||
              (await this.head(id)) ||
              (value.signature &&
                (await this.foods.get({ signature: value.signature })))
            )
              continue
            await this.foods.put(value)
            await this.recordFood(value)
            awaiting.push(id)
            imported++
          }
          for (const value of extra.recipes ?? []) {
            signal.throwIfAborted()
            if (value.origin === 'starter' && !value.favorite) continue
            offered++
            const id = 'recipe:' + value.id
            const localRecipe = await this.recipes.get(value.id)
            if (
              (localRecipe &&
                (localRecipe.origin === 'custom' || localRecipe.favorite)) ||
              (await this.base.get(id)) ||
              (await this.head(id))
            )
              continue
            await this.recipes.put(value)
            await this.recordChange({
              entity: 'recipe',
              id,
              kind: 'upsert',
              value,
            })
            awaiting.push(id)
            imported++
          }
          for (const value of extra.mealPlan ?? []) {
            signal.throwIfAborted()
            offered++
            const id = 'plannedMeal:' + value.id
            if (
              (await this.meals.get(value.id)) ||
              (await this.base.get(id)) ||
              (await this.head(id))
            )
              continue
            await this.meals.add(value)
            await this.recordChange({
              entity: 'plannedMeal',
              id,
              kind: 'upsert',
              value,
            })
            awaiting.push(id)
            imported++
          }
          if (
            extra.plannerPreferences &&
            !sameSyncValue(extra.plannerPreferences, defaultPreferences)
          ) {
            offered++
            const id = 'plannerPreferences:local'
            if (
              !(await this.planner.get('local')) &&
              !(await this.base.get(id)) &&
              !(await this.head(id))
            ) {
              await this.planner.add({
                ...extra.plannerPreferences,
                id: 'local',
              })
              await this.recordChange({
                entity: 'plannerPreferences',
                id,
                kind: 'upsert',
                value: extra.plannerPreferences,
              })
              awaiting.push(id)
              imported++
            }
          }
          for (const value of extra.shopping ?? []) {
            signal.throwIfAborted()
            offered++
            const id = 'shoppingItem:' + value.id
            if (
              (await this.shopping.get(value.id)) ||
              (await this.base.get(id)) ||
              (await this.head(id))
            )
              continue
            await this.shopping.add(value)
            await this.recordChange({
              entity: 'shoppingItem',
              id,
              kind: 'upsert',
              value,
            })
            awaiting.push(id)
            imported++
          }
        }
        for (const entry of entries) {
          signal.throwIfAborted()
          if (
            (await this.entries.get(entry.id)) ||
            (await this.base.get(entry.id)) ||
            (await this.head(entry.id)) ||
            (entry.planEntryId &&
              (await this.entries.get({ planEntryId: entry.planEntryId })))
          )
            continue
          await this.entries.add(entry)
          await this.record(entry.id, entry)
          awaiting.push(entry.id)
          imported++
        }
        signal.throwIfAborted()
        if (awaiting.length) {
          const meta = await this.meta.get('diary')
          const active = meta?.guestImport?.awaiting.length
            ? meta.guestImport
            : undefined
          await this.meta.put({
            ...meta,
            id: 'diary',
            cursor,
            guestDeferred: false,
            guestSetupPending: meta?.guestSetupPending || guestSetupPending,
            guestImport: {
              awaiting: [...(active?.awaiting ?? []), ...awaiting],
              confirmed: active?.confirmed ?? 0,
              skipped: (active?.skipped ?? 0) + offered - imported,
            },
          })
        }
        return { imported, skipped: offered - imported }
      },
    )
  }

  async snapshot(): Promise<DiarySyncSnapshot> {
    return this.db.transaction(
      'r',
      [...this.records, ...this.stores],
      async () => {
        const heads = await this.heads()
        const conflicts: DiarySyncSnapshot['conflicts'] = []
        let retryAt: number | undefined
        let blocked = 0
        let issue: QueueItem['issue']
        for (const item of heads) {
          if (item.state === 'conflict' && item.remote)
            conflicts.push({
              id: item.id,
              local: await this.readEntity(item),
              remote: item.remote,
            })
          if (item.state === 'blocked') {
            blocked++
            issue ??= item.issue
          }
          if (item.state === 'pending')
            retryAt = Math.min(retryAt ?? Infinity, item.retryAt)
        }
        const meta = await this.meta.get('diary')
        const progress = meta?.guestImport
        const outstanding = new Set(progress?.awaiting)
        return {
          count: await this.queue.count(),
          conflicts,
          blocked,
          issue,
          retryAt,
          initialized: meta?.cursor != null && !meta.cursor.startsWith('key:'),
          lastSuccess: meta?.lastSuccess,
          cloudHasData: Boolean(
            await this.base.filter((value) => !value.deleted).first(),
          ),
          guestDeferred: meta?.guestDeferred ?? false,
          ...(progress
            ? {
                guestImport: {
                  confirmed: progress.confirmed,
                  skipped: progress.skipped,
                  remaining: progress.awaiting.length,
                  issues: heads.filter(
                    (item) =>
                      outstanding.has(item.id) && item.state !== 'pending',
                  ).length,
                },
              }
            : {}),
        }
      },
    )
  }

  observe(onValue: (value: DiarySyncSnapshot) => void, onError: () => void) {
    const subscription = liveQuery(() => this.snapshot()).subscribe({
      next: onValue,
      error: onError,
    })
    return () => subscription.unsubscribe()
  }

  async retry() {
    await this.db.transaction('rw', this.queue, () =>
      this.queue.toCollection().modify((item) => {
        if (item.state === 'pending' || item.issue === 'retry-limit') {
          item.state = 'pending'
          item.issue = undefined
          item.attempts = 0
          item.retryAt = 0
        }
      }),
    )
  }
}
