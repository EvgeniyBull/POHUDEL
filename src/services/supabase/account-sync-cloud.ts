import type { AccountCloudRepository } from './cloud-repository.ts'
import { CloudError } from './cloud-errors.ts'
import {
  foodFields,
  readFood,
  readWeight,
  weightFields,
} from './cloud-mappers.ts'
import { cloudTransactions, mapSettings } from './cloud-transactions.ts'
import { cloudDiary } from './diary-sync-cloud.ts'
import { plannerCloud } from './planner-sync-cloud.ts'
import {
  sameSettings,
  sameSyncValue,
  settingsRevision,
} from './settings-sync-version.ts'
import type { SettingsRecords } from './settings-sync-version.ts'
import type {
  AccountScope,
  ChangePage,
  CloudRepository,
  Mutation,
  PushResult,
  RemoteRecord,
} from './sync-contract.ts'
import type { CloudRow } from './cloud-rows.ts'

type SettingsMutation = Extract<Mutation, { entity: 'settings' }>
type CollectionMutation = Extract<Mutation, { entity: 'weight' | 'food' }>
const settingsId = 'settings:local'

function settingsRecord(rows: SettingsRecords): RemoteRecord | undefined {
  if (!rows.profile && !rows.target && !rows.preferences) return undefined
  const base = {
    entity: 'settings' as const,
    id: settingsId,
    revision: settingsRevision(rows),
  }
  const value = mapSettings(rows)
  if (
    !value &&
    !rows.profile &&
    !rows.target &&
    rows.preferences?.deleted_at === null &&
    rows.preferences.goal_configuration === null
  )
    return undefined
  return value
    ? { ...base, kind: 'upsert', value }
    : { ...base, kind: 'delete' }
}

function weightRecord(row: CloudRow<'weight_measurements'>): RemoteRecord {
  const base = {
    entity: 'weight' as const,
    id: 'weight:' + row.day,
    revision: row.revision,
  }
  return row.deleted_at === null
    ? { ...base, kind: 'upsert', value: readWeight(row) }
    : { ...base, kind: 'delete' }
}

function foodRecord(row: CloudRow<'food_records'>): RemoteRecord {
  const base = {
    entity: 'food' as const,
    id: 'food:' + row.id,
    revision: row.revision,
  }
  return row.deleted_at === null
    ? { ...base, kind: 'upsert', value: readFood(row) }
    : { ...base, kind: 'delete' }
}

function issues(error: unknown): PushResult {
  if (!(error instanceof CloudError))
    return { kind: 'failed', reason: 'validation' }
  if (error.kind.startsWith('authentication'))
    return { kind: 'failed', reason: 'session' }
  if (error.kind === 'permission')
    return { kind: 'failed', reason: 'permission' }
  return {
    kind: 'failed',
    reason: error.retryable ? 'temporary' : 'validation',
  }
}

function reconcile(
  mutation: Mutation,
  remote: RemoteRecord | undefined,
): PushResult {
  if (!remote || remote.entity !== mutation.entity)
    return { kind: 'failed', reason: 'validation' }
  const equal =
    (mutation.kind === 'delete' && remote.kind === 'delete') ||
    (mutation.kind === 'upsert' &&
      remote.kind === 'upsert' &&
      (mutation.entity === 'settings' && remote.entity === 'settings'
        ? sameSettings(mutation.value, remote.value)
        : sameSyncValue(mutation.value, remote.value)))
  return equal
    ? { kind: 'accepted', revision: remote.revision }
    : { kind: 'conflict', remote }
}

type Stream = 'diary' | 'weight' | 'food' | 'planner'
type Cursors = Record<Stream, string | null>
function cursors(token: string | null): Cursors {
  const noHistory = { diary: null, weight: null, food: null, planner: null }
  if (!token) return noHistory
  const encoded = token.startsWith('key:all:')
    ? token.slice(8)
    : token.startsWith('all:')
      ? token.slice(4)
      : null
  if (!encoded) return { ...noHistory, diary: token }
  const [diary, weight, food, planner = null] = JSON.parse(encoded)
  return { diary, weight, food, planner }
}

export function accountCloud(
  scope: AccountScope,
  api: AccountCloudRepository,
): CloudRepository {
  const diary = cloudDiary(scope, api)
  const planner = plannerCloud(api)
  const weights = api.collection('weight_measurements')
  const foods = api.collection('food_records')

  async function saveSettings(
    mutation: SettingsMutation,
    signal: AbortSignal,
  ): Promise<PushResult> {
    if (mutation.kind === 'delete' || mutation.id !== settingsId)
      return { kind: 'failed', reason: 'validation' }
    const rows = await api.readSettings(signal)
    const remote = settingsRecord(rows)
    if (remote?.revision !== (mutation.baseRevision ?? undefined))
      return reconcile(mutation, remote)
    try {
      const result = await cloudTransactions(api).saveSettings(
        mutation.value,
        rows,
        signal,
      )
      const committed = { ...rows }
      for (const entry of result) {
        if (entry.table === 'nutrition_profiles') committed.profile = entry.row
        if (entry.table === 'nutrition_targets') committed.target = entry.row
        if (entry.table === 'user_preferences')
          committed.preferences = entry.row
      }
      return { kind: 'accepted', revision: settingsRevision(committed) }
    } catch (error) {
      if (
        error instanceof CloudError &&
        ['conflict', 'unique', 'not-found', 'deleted'].includes(error.kind)
      )
        return reconcile(
          mutation,
          settingsRecord(await api.readSettings(signal)),
        )
      throw error
    }
  }

  async function saveCollection(
    mutation: CollectionMutation,
    signal: AbortSignal,
  ): Promise<PushResult> {
    const base = mutation.baseRevision
    const id = mutation.id.slice(mutation.entity.length + 1)
    try {
      if (mutation.entity === 'weight') {
        const key = { day: id }
        if (mutation.kind === 'delete') {
          if (!base) return { kind: 'failed', reason: 'validation' }
          const row = await weights.remove(key, base, signal)
          return { kind: 'accepted', revision: row.revision }
        }
        const fields = weightFields(mutation.value)
        const row = !base
          ? await weights.create(key, fields, signal)
          : mutation.restore
            ? await weights.restore(key, fields, base, signal)
            : await weights.update(key, fields, base, signal)
        return { kind: 'accepted', revision: row.revision }
      }
      const key = { id }
      if (mutation.kind === 'delete') {
        if (!base) return { kind: 'failed', reason: 'validation' }
        const row = await foods.remove(key, base, signal)
        return { kind: 'accepted', revision: row.revision }
      }
      const fields = foodFields(mutation.value, mutation.value.signature)
      const row = !base
        ? await foods.create(key, fields, signal)
        : mutation.restore
          ? await foods.restore(key, fields, base, signal)
          : await foods.update(key, fields, base, signal)
      return { kind: 'accepted', revision: row.revision }
    } catch (error) {
      if (
        !(error instanceof CloudError) ||
        !['conflict', 'unique', 'not-found', 'deleted'].includes(error.kind)
      )
        throw error
      if (mutation.entity === 'weight') {
        const row = await weights.get({ day: id }, { tombstone: true, signal })
        return reconcile(mutation, row ? weightRecord(row) : undefined)
      }
      const row = await foods.get({ id }, { tombstone: true, signal })
      return reconcile(mutation, row ? foodRecord(row) : undefined)
    }
  }

  async function weightChanges(
    after: string | null,
    limit: number,
    signal: AbortSignal,
  ): Promise<ChangePage> {
    if (after === null || after.startsWith('key:')) {
      const page = await weights.list({
        after: after ? { day: after.slice(4) } : undefined,
        limit,
        signal,
        tombstones: true,
      })
      return {
        records: page.items.map(weightRecord),
        cursor: page.next ? 'key:' + page.next.day : '0',
        hasMore: true,
      }
    }
    const page = await weights.changes(after, { limit, signal })
    return {
      records: page.items.map(weightRecord),
      cursor: page.cursor,
      hasMore: page.hasMore,
    }
  }

  async function foodChanges(
    after: string | null,
    limit: number,
    signal: AbortSignal,
  ): Promise<ChangePage> {
    if (after === null || after.startsWith('key:')) {
      const page = await foods.list({
        after: after ? { id: after.slice(4) } : undefined,
        limit,
        signal,
        tombstones: true,
      })
      return {
        records: page.items.map(foodRecord),
        cursor: page.next ? 'key:' + page.next.id : '0',
        hasMore: true,
      }
    }
    const page = await foods.changes(after, { limit, signal })
    return {
      records: page.items.map(foodRecord),
      cursor: page.cursor,
      hasMore: page.hasMore,
    }
  }

  return {
    scope,
    async apply(mutation, signal) {
      try {
        if (mutation.entity === 'settings')
          return await saveSettings(mutation, signal)
        if (mutation.entity === 'weight' || mutation.entity === 'food')
          return await saveCollection(mutation, signal)
        if (
          mutation.entity === 'recipe' ||
          mutation.entity === 'plannedMeal' ||
          mutation.entity === 'plannerPreferences' ||
          mutation.entity === 'shoppingItem'
        )
          return await planner.apply(mutation, signal)
        return await diary.apply(mutation, signal)
      } catch (error) {
        if (signal.aborted) throw error
        return issues(error)
      }
    },
    async changes(after, limit, signal) {
      const before = cursors(after)
      const [diaryPage, weightsPage, foodsPage, plannerPage, rows] =
        await Promise.all([
          diary.changes(before.diary, limit, signal),
          weightChanges(before.weight, limit, signal),
          foodChanges(before.food, limit, signal),
          planner.changes(before.planner, limit, signal),
          api.readSettings(signal),
        ])
      const profile = settingsRecord(rows)
      const pages = [diaryPage, weightsPage, foodsPage, plannerPage]
      const vector = pages.map((page) => page.cursor)
      const bootstrapping = vector.some(
        (cursor) => cursor === null || cursor.startsWith('key:'),
      )
      return {
        records: [
          ...(profile ? [profile] : []),
          ...pages.flatMap((page) => page.records),
        ],
        cursor: (bootstrapping ? 'key:all:' : 'all:') + JSON.stringify(vector),
        hasMore: pages.some((page) => page.hasMore),
      }
    },
  }
}
