import type { CloudRepository, SyncJournal, Mutation } from './sync-contract.ts'

const batchSize = 50
const retryLimit = 6

export function retryDelay(attempts: number, random: number) {
  const bounded = Math.min(60_000, 1000 * 2 ** Math.max(0, attempts - 1))
  return Math.round(bounded * (0.5 + random * 0.5))
}

export type CycleResult =
  | { kind: 'ready'; hasMore: boolean }
  | { kind: 'session' | 'cancelled' }
  | { kind: 'unavailable'; error: unknown }

export class SyncEngine {
  private running?: Promise<CycleResult>
  private readonly local: SyncJournal
  private readonly remote: CloudRepository
  private readonly clock: () => number
  private readonly random: () => number

  constructor(
    local: SyncJournal,
    remote: CloudRepository,
    clock = Date.now,
    random = Math.random,
  ) {
    if (
      local.scope.userId !== remote.scope.userId ||
      local.scope.project !== remote.scope.project
    )
      throw new Error('Cannot synchronize different account scopes')
    this.local = local
    this.remote = remote
    this.clock = clock
    this.random = random
  }

  run(signal: AbortSignal) {
    this.running ??= this.local
      .exclusive(signal, (checkLease) => this.cycle(signal, checkLease))
      .catch((error: unknown): CycleResult =>
        signal.aborted ? { kind: 'cancelled' } : { kind: 'unavailable', error },
      )
      .finally(() => {
        this.running = undefined
      })
    return this.running
  }

  private async cycle(
    signal: AbortSignal,
    checkLease?: () => void,
  ): Promise<CycleResult> {
    const check = () => {
      signal.throwIfAborted()
      checkLease?.()
    }
    check()
    const batch = await this.local.pending(this.clock(), batchSize)
    for (const item of batch) {
      check()
      const { attempts, retryAt, ...mutation } = item
      // The retry deadline is local metadata and is never sent to the provider.
      if (retryAt > this.clock()) continue
      const answer = await this.remote.apply(
        mutation satisfies Mutation,
        signal,
      )
      check()
      switch (answer.kind) {
        case 'accepted':
          await this.local.confirm(item.operationId, answer.revision)
          break
        case 'conflict':
          if (
            answer.remote.entity !== item.entity ||
            answer.remote.id !== item.id
          )
            throw new Error('Unexpected conflict record')
          await this.local.preserveConflict(item.operationId, answer.remote)
          break
        case 'failed': {
          if (answer.reason === 'session') return { kind: 'session' }
          if (answer.reason !== 'temporary')
            await this.local.block(item.operationId, answer.reason)
          else if (attempts + 1 >= retryLimit)
            await this.local.block(item.operationId, 'retry-limit')
          else
            await this.local.postpone(
              item.operationId,
              attempts + 1,
              this.clock() + retryDelay(attempts + 1, this.random()),
            )
        }
      }
    }
    check()
    const checkpoint = await this.local.checkpoint()
    check()
    const page = await this.remote.changes(checkpoint, batchSize, signal)
    check()
    if (page.hasMore && (!page.cursor || page.cursor === checkpoint))
      throw new Error('Remote change cursor did not advance')
    await this.local.applyPage(page, checkpoint)
    return {
      kind: 'ready',
      hasMore: page.hasMore || batch.length === batchSize,
    }
  }
}
