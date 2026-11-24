import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from './database.types.ts'
import { CloudError, cloudError } from './cloud-errors.ts'
import {
  cloudKeys,
  counter,
  day,
  isCloudRow,
  jsonObject,
  keyOf,
} from './cloud-rows.ts'
import type {
  CloudCreate,
  CloudKey,
  CloudPatch,
  CloudRow,
  CloudTable,
} from './cloud-rows.ts'

type ReadOptions = { limit?: number; signal?: AbortSignal }
type DateTable =
  'weight_measurements' | 'diary_entries' | 'meal_plans' | 'planned_meals'
type DayFilter<T> = T extends DateTable
  ? { from?: string; through?: string }
  : { from?: never; through?: never }
type ParentFilter<T> = T extends 'recipe_ingredients' | 'shopping_items'
  ? { parentKey?: string }
  : { parentKey?: never }
type ReadArgs = Database['public']['Functions']['pohudel_cloud_read']['Args']
type IngredientGuard = { id: string; revisions: Record<string, string> }

type BoundMutation<T extends CloudTable> = { table: T; key: CloudKey<T> } & (
  | { action: 'create'; fields: CloudCreate<T> }
  | { action: 'update' | 'restore'; fields: CloudPatch<T>; expected: string }
  | { action: 'remove'; expected: string }
)
export type CloudMutation<T extends CloudTable = CloudTable> = {
  [K in T]: BoundMutation<K>
}[T]

type MutationResult<O> = O extends { table: infer T extends CloudTable }
  ? { table: T; row: CloudRow<T> }
  : never

export async function openCloudRepository(
  client: SupabaseClient<Database>,
  expectedOwner: string,
) {
  const { data, error } = await client.auth.getUser()
  if (error?.name === 'AuthSessionMissingError' || (!error && !data.user))
    throw new CloudError('authentication-required')
  if (error) throw cloudError(error.status ?? 0, error.code)
  if (data.user?.id !== expectedOwner || data.user.is_anonymous)
    throw new CloudError('permission')
  const owner = data.user.id

  function pageSize(limit = 50) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new CloudError('validation')
    return limit
  }

  async function read<T extends CloudTable>(
    table: T,
    args: Omit<ReadArgs, 'expected_owner' | 'relation'>,
    signal?: AbortSignal,
  ): Promise<CloudRow<T>[]> {
    signal?.throwIfAborted()
    const request = client.rpc('pohudel_cloud_read', {
      expected_owner: owner,
      relation: table,
      ...args,
    })
    const { data, error, status } = await (signal
      ? request.abortSignal(signal)
      : request)
    signal?.throwIfAborted()
    if (error) throw cloudError(status, error.code, error.details)
    if (
      !Array.isArray(data) ||
      !data.every((row): row is CloudRow<T> & Json =>
        isCloudRow(table, row, owner),
      )
    )
      throw new CloudError('invalid-response')
    return data
  }

  async function send<T extends CloudTable>(
    operations: readonly BoundMutation<T>[],
    signal?: AbortSignal,
    ingredientGuard?: IngredientGuard,
  ) {
    signal?.throwIfAborted()
    if (
      operations.length < 1 ||
      operations.length > 100 ||
      operations.some(
        (item) =>
          item.action !== 'create' &&
          (!counter(item.expected) || item.expected === '0'),
      )
    )
      throw new CloudError('validation')
    const request = client.rpc('pohudel_cloud_write', {
      expected_owner: owner,
      ingredient_guard: ingredientGuard,
      operations: operations.map(({ table, key, action, ...data }) => ({
        table,
        key,
        action,
        ...('fields' in data ? { fields: { ...data.fields } } : {}),
        ...('expected' in data ? { expected: data.expected } : {}),
      })),
    })
    const { data, error, status } = await (signal
      ? request.abortSignal(signal)
      : request)
    signal?.throwIfAborted()
    if (error) throw cloudError(status, error.code, error.details)
    if (!Array.isArray(data) || data.length !== operations.length)
      throw new CloudError('invalid-response')
    return operations.map((item, index) => {
      const row = data[index]
      if (
        !isCloudRow(item.table, row, owner) ||
        !cloudKeys[item.table].every(
          (key) => Reflect.get(row, key) === Reflect.get(item.key, key),
        ) ||
        (item.action === 'remove') !== (row.deleted_at !== null)
      )
        throw new CloudError('invalid-response')
      return { table: item.table, row }
    })
  }

  async function batch<const O extends readonly CloudMutation[]>(
    operations: O,
    signal?: AbortSignal,
    ingredientGuard?: IngredientGuard,
  ) {
    const checked = await send<CloudTable>(operations, signal, ingredientGuard)
    // Validation preserves the input tuple's length, order and table-to-row association.
    return checked as { readonly [I in keyof O]: MutationResult<O[I]> }
  }

  function collection<T extends CloudTable>(table: T) {
    async function write(input: BoundMutation<T>, signal?: AbortSignal) {
      const [result] = await send([input], signal)
      if (!result) throw new CloudError('invalid-response')
      return result.row
    }

    return {
      async get(
        key: CloudKey<T>,
        options?: { tombstone?: boolean; signal?: AbortSignal },
      ) {
        const [row] = await read(
          table,
          { lookup: key, page_size: 1 },
          options?.signal,
        )
        if (
          row &&
          !cloudKeys[table].every(
            (name) => Reflect.get(row, name) === key[name],
          )
        )
          throw new CloudError('invalid-response')
        if (!row || (row.deleted_at !== null && !options?.tombstone))
          return null
        return row
      },
      async list(
        options: ReadOptions &
          DayFilter<T> &
          ParentFilter<T> & { after?: CloudKey<T>; tombstones?: boolean } = {},
      ) {
        const limit = pageSize(options.limit)
        if (
          (options.from !== undefined && !day(options.from)) ||
          (options.through !== undefined && !day(options.through)) ||
          (options.from && options.through && options.from > options.through)
        )
          throw new CloudError('validation')
        const rows = await read(
          table,
          {
            after_key: options.after,
            from_day: options.from,
            through_day: options.through,
            parent_key: options.parentKey,
            include_deleted: options.tombstones,
            page_size: limit + 1,
          },
          options.signal,
        )
        const items = rows.slice(0, limit)
        const last = items.at(-1)
        return {
          items,
          next: rows.length > limit && last ? keyOf(table, last) : null,
        }
      },
      async changes(after: string, options: ReadOptions = {}) {
        if (!counter(after)) throw new CloudError('validation')
        const limit = pageSize(options.limit)
        const rows = await read(
          table,
          { after_change: after, page_size: limit + 1 },
          options.signal,
        )
        const items = rows.slice(0, limit)
        let cursor = after
        for (const row of items) {
          if (BigInt(row.change_seq) <= BigInt(cursor))
            throw new CloudError('invalid-response')
          cursor = row.change_seq
        }
        return { items, cursor, hasMore: rows.length > limit }
      },
      create(key: CloudKey<T>, fields: CloudCreate<T>, signal?: AbortSignal) {
        return write({ table, key, fields, action: 'create' }, signal)
      },
      update(
        key: CloudKey<T>,
        fields: CloudPatch<T>,
        expected: string,
        signal?: AbortSignal,
      ) {
        return write({ table, key, fields, expected, action: 'update' }, signal)
      },
      remove(key: CloudKey<T>, expected: string, signal?: AbortSignal) {
        return write({ table, key, expected, action: 'remove' }, signal)
      },
      restore(
        key: CloudKey<T>,
        fields: CloudPatch<T>,
        expected: string,
        signal?: AbortSignal,
      ) {
        return write(
          { table, key, fields, expected, action: 'restore' },
          signal,
        )
      },
    }
  }

  async function readSettings(signal?: AbortSignal) {
    signal?.throwIfAborted()
    const request = client.rpc('pohudel_cloud_settings', {
      expected_owner: owner,
    })
    const { data, error, status } = await (signal
      ? request.abortSignal(signal)
      : request)
    signal?.throwIfAborted()
    if (error) throw cloudError(status, error.code, error.details)
    if (!jsonObject(data)) throw new CloudError('invalid-response')
    const { profile, target, preferences } = data
    if (
      (profile !== null && !isCloudRow('nutrition_profiles', profile, owner)) ||
      (target !== null && !isCloudRow('nutrition_targets', target, owner)) ||
      (preferences !== null &&
        !isCloudRow('user_preferences', preferences, owner))
    )
      throw new CloudError('invalid-response')
    return { profile, target, preferences }
  }

  async function logPlanned(
    plannedId: string,
    expected: string,
    diaryId: string,
    snapshot: Json,
    grams: number,
    signal?: AbortSignal,
  ) {
    if (
      !counter(expected) ||
      expected === '0' ||
      !Number.isFinite(grams) ||
      grams <= 0
    )
      throw new CloudError('validation')
    signal?.throwIfAborted()
    const request = client.rpc('pohudel_log_planned_meal', {
      expected_owner: owner,
      planned_id: plannedId,
      expected_revision: expected,
      diary_id: diaryId,
      snapshot,
      grams,
    })
    const { data, error, status } = await (signal
      ? request.abortSignal(signal)
      : request)
    signal?.throwIfAborted()
    if (error) throw cloudError(status, error.code, error.details)
    if (
      !isCloudRow('diary_entries', data, owner) ||
      data.plan_entry_id !== plannedId ||
      data.deleted_at !== null
    )
      throw new CloudError('invalid-response')
    return data
  }

  async function loggedPlans(ids: string[], signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (!ids.length) return new Set<string>()
    if (ids.length > 100) throw new CloudError('validation')
    const request = client.rpc('pohudel_cloud_logged_meals', {
      expected_owner: owner,
      planned_ids: ids,
    })
    const { data, error, status } = await (signal
      ? request.abortSignal(signal)
      : request)
    signal?.throwIfAborted()
    if (error) throw cloudError(status, error.code, error.details)
    const queried = new Set(ids)
    if (
      !Array.isArray(data) ||
      !data.every(
        (id): id is string => typeof id === 'string' && queried.has(id),
      )
    )
      throw new CloudError('invalid-response')
    return new Set(data)
  }

  return { owner, collection, batch, readSettings, logPlanned, loggedPlans }
}

export type AccountCloudRepository = Awaited<
  ReturnType<typeof openCloudRepository>
>
