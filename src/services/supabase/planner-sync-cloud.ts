import { starterRecipes } from '../planner/starter-recipes.ts'
import { CloudError } from './cloud-errors.ts'
import {
  plannedFields,
  plannerFields,
  readPlanned,
  readPlanner,
  readRecipe,
  readShopping,
  shoppingFields,
} from './cloud-mappers.ts'
import type { AccountCloudRepository } from './cloud-repository.ts'
import type { CloudRow } from './cloud-rows.ts'
import { cloudTransactions } from './cloud-transactions.ts'
import {
  groupRevision,
  samePlannedMeal,
  sameRecipe,
  sameSyncValue,
} from './settings-sync-version.ts'
import type {
  ChangePage,
  Mutation,
  PushResult,
  RemoteRecord,
} from './sync-contract.ts'

type Feature = 'recipe' | 'plannedMeal' | 'plannerPreferences' | 'shoppingItem'
type PlannerMutation = Extract<Mutation, { entity: Feature }>

function stale(error: unknown) {
  return (
    error instanceof CloudError &&
    ['conflict', 'unique', 'not-found', 'deleted'].includes(error.kind)
  )
}

function accepted(revision: string): PushResult {
  return { kind: 'accepted', revision }
}

function reconcile(
  mutation: PlannerMutation,
  record?: RemoteRecord,
): PushResult {
  if (!record) return { kind: 'failed', reason: 'validation' }
  const same =
    (mutation.kind === 'delete' && record.kind === 'delete') ||
    (mutation.kind === 'upsert' &&
      record.kind === 'upsert' &&
      (mutation.entity === 'recipe' && record.entity === 'recipe'
        ? sameRecipe(mutation.value, record.value)
        : mutation.entity === 'plannedMeal' && record.entity === 'plannedMeal'
          ? samePlannedMeal(mutation.value, record.value)
          : sameSyncValue(mutation.value, record.value)))
  return same ? accepted(record.revision) : { kind: 'conflict', remote: record }
}

function plannedRecord(row: CloudRow<'planned_meals'>): RemoteRecord {
  const metadata = {
    entity: 'plannedMeal' as const,
    id: 'plannedMeal:' + row.id,
    revision: row.revision,
  }
  if (row.deleted_at !== null) return { ...metadata, kind: 'delete' }
  const { logged: unused, ...value } = readPlanned(row, false)
  void unused
  return { ...metadata, kind: 'upsert', value }
}
function preferenceRecord(row: CloudRow<'planner_preferences'>): RemoteRecord {
  const metadata = {
    entity: 'plannerPreferences' as const,
    id: 'plannerPreferences:local',
    revision: row.revision,
  }
  return row.deleted_at === null
    ? { ...metadata, kind: 'upsert', value: readPlanner(row) }
    : { ...metadata, kind: 'delete' }
}
function shoppingRecord(row: CloudRow<'shopping_items'>): RemoteRecord {
  const metadata = {
    entity: 'shoppingItem' as const,
    id: 'shoppingItem:' + row.id,
    revision: row.revision,
  }
  return row.deleted_at === null
    ? { ...metadata, kind: 'upsert', value: readShopping(row) }
    : { ...metadata, kind: 'delete' }
}

async function stream<T>(
  cursor: string | null,
  bootstrap: (after?: string) => Promise<{ items: T[]; next: string | null }>,
  incremental: (
    after: string,
  ) => Promise<{ items: T[]; cursor: string; hasMore: boolean }>,
) {
  if (cursor === null || cursor.startsWith('key:')) {
    const page = await bootstrap(cursor?.slice(4))
    return {
      items: page.items,
      cursor: page.next ? 'key:' + page.next : '0',
      hasMore: true,
    }
  }
  return incremental(cursor)
}

export function plannerCloud(api: AccountCloudRepository) {
  const recipes = api.collection('recipes')
  const ingredients = api.collection('recipe_ingredients')
  const favorites = api.collection('recipe_favorites')
  const plans = api.collection('meal_plans')
  const meals = api.collection('planned_meals')
  const preferences = api.collection('planner_preferences')
  const lists = api.collection('shopping_lists')
  const shopping = api.collection('shopping_items')
  const transactions = cloudTransactions(api)

  async function recipeRows(id: string, signal: AbortSignal) {
    const starter = starterRecipes.find((value) => value.id === id)
    const favorite = await favorites.get(
      { recipe_key: id },
      { tombstone: true, signal },
    )
    if (starter) return { recipe: null, ingredients: [], favorite, starter }
    const recipe = await recipes.get({ id }, { tombstone: true, signal })
    if (!recipe || recipe.deleted_at !== null)
      return { recipe, ingredients: [], favorite }
    const page = await ingredients.list({
      parentKey: id,
      tombstones: true,
      limit: 100,
      signal,
    })
    if (page.next) throw new CloudError('invalid-response')
    // A content write changes the aggregate parent revision in the same transaction.
    const latest = await recipes.get({ id }, { tombstone: true, signal })
    if (latest?.revision !== recipe.revision) throw new CloudError('server')
    return { recipe, ingredients: page.items, favorite }
  }

  function recipeRecord(
    id: string,
    rows: Awaited<ReturnType<typeof recipeRows>>,
  ): RemoteRecord | undefined {
    const { recipe, ingredients: items, favorite, starter } = rows
    if (!recipe && !favorite) return undefined
    const revision = groupRevision([recipe, favorite, ...items])
    const meta = { entity: 'recipe' as const, id: 'recipe:' + id, revision }
    if (starter)
      return {
        ...meta,
        kind: 'upsert',
        value: { ...starter, favorite: favorite?.deleted_at === null },
      }
    if (recipe?.deleted_at === null)
      return {
        ...meta,
        kind: 'upsert',
        value: readRecipe(recipe, items, favorite?.deleted_at === null),
      }
    return { ...meta, kind: 'delete' }
  }

  async function writeRecipe(
    mutation: Extract<PlannerMutation, { entity: 'recipe' }>,
    id: string,
    signal: AbortSignal,
  ) {
    const rows = await recipeRows(id, signal)
    const remote = recipeRecord(id, rows)
    if (
      (remote?.revision ?? null) !== mutation.baseRevision &&
      !(remote === undefined && mutation.baseRevision === '0:0:0')
    )
      return reconcile(mutation, remote)
    if (rows.starter) {
      if (mutation.kind !== 'upsert')
        return { kind: 'failed', reason: 'validation' } as const
      const key = { recipe_key: id }
      if (mutation.value.favorite) {
        if (!rows.favorite) await favorites.create(key, {}, signal)
        else if (rows.favorite.deleted_at !== null)
          await favorites.restore(key, {}, rows.favorite.revision, signal)
      } else if (rows.favorite?.deleted_at === null)
        await favorites.remove(key, rows.favorite.revision, signal)
      else return accepted(remote?.revision ?? '0:0:0')
    } else if (mutation.kind === 'delete') {
      if (!rows.recipe) return { kind: 'failed', reason: 'validation' } as const
      if (rows.recipe.deleted_at === null)
        await recipes.remove({ id }, rows.recipe.revision, signal)
    } else {
      // Explicit restoration can reinsert existing ingredient positions after a recipe tombstone.
      if (rows.recipe?.deleted_at) {
        const page = await ingredients.list({
          parentKey: id,
          tombstones: true,
          limit: 100,
          signal,
        })
        if (page.next) throw new CloudError('invalid-response')
        rows.ingredients = page.items
      }
      await transactions.saveRecipe(mutation.value, rows, signal)
    }
    return reconcile(mutation, recipeRecord(id, await recipeRows(id, signal)))
  }

  return {
    async apply(
      mutation: PlannerMutation,
      signal: AbortSignal,
    ): Promise<PushResult> {
      const id = mutation.id.slice(mutation.entity.length + 1)
      const base = mutation.baseRevision
      try {
        if (mutation.entity === 'recipe')
          return await writeRecipe(mutation, id, signal)
        if (mutation.entity === 'plannerPreferences') {
          if (mutation.kind === 'delete')
            return base
              ? accepted((await preferences.remove({}, base, signal)).revision)
              : { kind: 'failed', reason: 'validation' }
          const fields = plannerFields(mutation.value)
          const row = !base
            ? await preferences.create({}, fields, signal)
            : mutation.restore
              ? await preferences.restore({}, fields, base, signal)
              : await preferences.update({}, fields, base, signal)
          return accepted(row.revision)
        }
        if (mutation.entity === 'plannedMeal') {
          if (mutation.kind === 'delete')
            return base
              ? accepted((await meals.remove({ id }, base, signal)).revision)
              : { kind: 'failed', reason: 'validation' }
          const entry = mutation.value
          const fields = plannedFields(entry)
          if (
            entry.recipe.origin === 'custom' &&
            !base &&
            !(await recipes.get({ id: entry.recipe.id }, { signal }))
          )
            return { kind: 'failed', reason: 'temporary' }
          const parent = await plans.get(
            { day: entry.day },
            { tombstone: true, signal },
          )
          if (parent?.deleted_at)
            return { kind: 'failed', reason: 'validation' }
          if (!base && !parent) {
            const result = await transactions.savePlan(
              entry.day,
              null,
              [{ entry, current: null }],
              signal,
            )
            const row = result.find((item) => item.table === 'planned_meals')
            if (!row) throw new CloudError('invalid-response')
            return accepted(row.row.revision)
          }
          const row = !base
            ? await meals.create({ id }, fields, signal)
            : mutation.restore
              ? await meals.restore({ id }, fields, base, signal)
              : await meals.update({ id }, fields, base, signal)
          return accepted(row.revision)
        }
        if (mutation.kind === 'delete')
          return base
            ? accepted((await shopping.remove({ id }, base, signal)).revision)
            : { kind: 'failed', reason: 'validation' }
        const fields = shoppingFields(mutation.value, 'local')
        const parent = await lists.get(
          { list_key: 'local' },
          { tombstone: true, signal },
        )
        if (parent?.deleted_at) return { kind: 'failed', reason: 'validation' }
        if (!base && !parent) {
          const result = await transactions.saveShoppingList(
            'local',
            null,
            [{ item: mutation.value, current: null }],
            signal,
          )
          const row = result.find((item) => item.table === 'shopping_items')
          if (!row) throw new CloudError('invalid-response')
          return accepted(row.row.revision)
        }
        const row = !base
          ? await shopping.create({ id }, fields, signal)
          : mutation.restore
            ? await shopping.restore({ id }, fields, base, signal)
            : await shopping.update({ id }, fields, base, signal)
        return accepted(row.revision)
      } catch (error) {
        if (!stale(error)) throw error
        if (mutation.entity === 'recipe')
          return reconcile(
            mutation,
            recipeRecord(id, await recipeRows(id, signal)),
          )
        const options = { tombstone: true, signal }
        if (mutation.entity === 'plannerPreferences') {
          const row = await preferences.get({}, options)
          return reconcile(mutation, row ? preferenceRecord(row) : undefined)
        }
        if (mutation.entity === 'plannedMeal') {
          const row = await meals.get({ id }, options)
          return row
            ? reconcile(mutation, plannedRecord(row))
            : { kind: 'failed', reason: base ? 'validation' : 'temporary' }
        }
        const row = await shopping.get({ id }, options)
        return row
          ? reconcile(mutation, shoppingRecord(row))
          : { kind: 'failed', reason: base ? 'validation' : 'temporary' }
      }
    },

    async changes(
      after: string | null,
      limit: number,
      signal: AbortSignal,
    ): Promise<ChangePage> {
      const previous: (string | null)[] = after
        ? JSON.parse(after.startsWith('key:') ? after.slice(4) : after)
        : []
      const opts = { limit, signal, tombstones: true }
      const changeOpts = { limit, signal }
      const recipeOpts = { ...opts, limit: Math.min(limit, 10) }
      const recipeChangeOpts = { ...changeOpts, limit: recipeOpts.limit }
      const pages = await Promise.all([
        stream(
          previous[0] ?? null,
          async (key) => {
            const page = await recipes.list({
              ...recipeOpts,
              after: key ? { id: key } : undefined,
            })
            return { items: page.items, next: page.next?.id ?? null }
          },
          (key) => recipes.changes(key, recipeChangeOpts),
        ),
        stream(
          previous[1] ?? null,
          async (key) => {
            const composite = key ? JSON.parse(key) : undefined
            const page = await ingredients.list({
              ...recipeOpts,
              after: composite,
            })
            return {
              items: page.items,
              next: page.next ? JSON.stringify(page.next) : null,
            }
          },
          (key) => ingredients.changes(key, recipeChangeOpts),
        ),
        stream(
          previous[2] ?? null,
          async (key) => {
            const page = await favorites.list({
              ...recipeOpts,
              after: key ? { recipe_key: key } : undefined,
            })
            return { items: page.items, next: page.next?.recipe_key ?? null }
          },
          (key) => favorites.changes(key, recipeChangeOpts),
        ),
        stream(
          previous[3] ?? null,
          async (key) => {
            const page = await meals.list({
              ...opts,
              after: key ? { id: key } : undefined,
            })
            return { items: page.items, next: page.next?.id ?? null }
          },
          (key) => meals.changes(key, changeOpts),
        ),
        stream(
          previous[4] ?? null,
          async () => {
            const row = await preferences.get({}, { tombstone: true, signal })
            return { items: row ? [row] : [], next: null }
          },
          (key) => preferences.changes(key, changeOpts),
        ),
        stream(
          previous[5] ?? null,
          async (key) => {
            const page = await shopping.list({
              ...opts,
              parentKey: 'local',
              after: key ? { id: key } : undefined,
            })
            return { items: page.items, next: page.next?.id ?? null }
          },
          (key) => shopping.changes(key, changeOpts),
        ),
      ])
      const [
        recipePage,
        ingredientPage,
        favoritePage,
        mealPage,
        preferencePage,
        shoppingPage,
      ] = pages
      const recipeIds = new Set([
        ...recipePage.items.map(({ id }) => id),
        ...ingredientPage.items.map(({ recipe_id }) => recipe_id),
        ...favoritePage.items.map(({ recipe_key }) => recipe_key),
      ])
      const records: RemoteRecord[] = []
      const keys = [...recipeIds]
      for (let offset = 0; offset < keys.length; offset += 4) {
        signal.throwIfAborted()
        const group = await Promise.all(
          keys
            .slice(offset, offset + 4)
            .map(async (id) => recipeRecord(id, await recipeRows(id, signal))),
        )
        for (const recipe of group) if (recipe) records.push(recipe)
      }
      const positions = pages.map((page) => page.cursor)
      return {
        records: [
          ...records,
          ...mealPage.items.map(plannedRecord),
          ...preferencePage.items.map(preferenceRecord),
          ...shoppingPage.items
            .filter((item) => item.list_key === 'local')
            .map(shoppingRecord),
        ],
        cursor:
          (positions.some((value) => value.startsWith('key:')) ? 'key:' : '') +
          JSON.stringify(positions),
        hasMore: pages.some((page) => page.hasMore),
      }
    },
  }
}
