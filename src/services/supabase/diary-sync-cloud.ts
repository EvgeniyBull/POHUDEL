import { sameDiary } from '../nutrition/diary-snapshot.ts'
import { CloudError } from './cloud-errors.ts'
import { diaryFields, readDiary } from './cloud-mappers.ts'
import type { AccountCloudRepository } from './cloud-repository.ts'
import type { CloudRow } from './cloud-rows.ts'
import type {
  AccountScope,
  CloudRepository,
  Mutation,
  RemoteRecord,
} from './sync-contract.ts'

function remoteDiary(row: CloudRow<'diary_entries'>): RemoteRecord {
  const identity = {
    entity: 'diary' as const,
    id: row.id,
    revision: row.revision,
  }
  return row.deleted_at === null
    ? { ...identity, kind: 'upsert', value: readDiary(row) }
    : { ...identity, kind: 'delete' }
}

function failure(error: unknown) {
  if (!(error instanceof CloudError)) return 'validation' as const
  if (error.kind.startsWith('authentication')) return 'session' as const
  if (error.kind === 'permission') return 'permission' as const
  return error.retryable ? ('temporary' as const) : ('validation' as const)
}

export function cloudDiary(
  scope: AccountScope,
  repository: AccountCloudRepository,
): CloudRepository {
  if (repository.owner !== scope.userId)
    throw new Error('Mismatched cloud account')
  const diary = repository.collection('diary_entries')

  async function settle(mutation: Mutation, signal: AbortSignal) {
    const row = await diary.get(
      { id: mutation.id },
      { tombstone: true, signal },
    )
    if (!row) return { kind: 'failed', reason: 'validation' } as const
    const remote = remoteDiary(row)
    // A replay after an ambiguous write is safe only when it converges to the exact intent.
    if (
      mutation.entity === 'diary' &&
      remote.entity === 'diary' &&
      ((remote.kind === 'delete' && mutation.kind === 'delete') ||
        (remote.kind === 'upsert' &&
          mutation.kind === 'upsert' &&
          sameDiary(remote.value, mutation.value)))
    )
      return { kind: 'accepted', revision: row.revision } as const
    return { kind: 'conflict', remote } as const
  }

  return {
    scope,
    async apply(mutation, signal) {
      if (mutation.entity !== 'diary')
        return { kind: 'failed', reason: 'validation' }
      const key = { id: mutation.id }
      try {
        let row: CloudRow<'diary_entries'>
        if (mutation.kind === 'delete') {
          if (mutation.baseRevision === null)
            return { kind: 'failed', reason: 'validation' }
          row = await diary.remove(key, mutation.baseRevision, signal)
        } else {
          const plannedId = mutation.value.planEntryId
          const linkedPlan =
            plannedId && (mutation.baseRevision === null || mutation.restore)
              ? await repository
                  .collection('planned_meals')
                  .get({ id: plannedId }, { signal })
              : null
          const fields = diaryFields(
            mutation.value,
            linkedPlan ? { plannedId: linkedPlan.id } : undefined,
          )
          if (mutation.baseRevision === null)
            row = await diary.create(key, fields, signal)
          else if (mutation.restore)
            row = await diary.restore(
              key,
              fields,
              mutation.baseRevision,
              signal,
            )
          else {
            // Existing server-side links belong to their source records. A diary edit preserves them.
            const {
              food_id: unusedFood,
              linked_plan_id: unusedPlan,
              ...patch
            } = fields
            void unusedFood
            void unusedPlan
            row = await diary.update(key, patch, mutation.baseRevision, signal)
          }
        }
        return { kind: 'accepted', revision: row.revision }
      } catch (error) {
        if (signal.aborted) throw error
        if (
          error instanceof CloudError &&
          ['deleted', 'unique', 'conflict', 'not-found'].includes(error.kind)
        ) {
          try {
            return await settle(mutation, signal)
          } catch (issue) {
            if (signal.aborted) throw issue
            return { kind: 'failed', reason: failure(issue) }
          }
        }
        return { kind: 'failed', reason: failure(error) }
      }
    },
    async changes(after, limit, signal) {
      if (after === null || after.startsWith('key:')) {
        const page = await diary.list({
          after: after ? { id: after.slice(4) } : undefined,
          limit,
          signal,
          tombstones: true,
        })
        return {
          records: page.items.map(remoteDiary),
          cursor: page.next ? 'key:' + page.next.id : '0',
          hasMore: true,
        }
      }
      const page = await diary.changes(after, { limit, signal })
      return {
        records: page.items.map(remoteDiary),
        cursor: page.cursor,
        hasMore: page.hasMore,
      }
    },
  }
}
