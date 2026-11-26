import type {
  DiaryEntry,
  Food,
  Language,
  ProfileSettings,
  WeightRecord,
} from '../../types/nutrition.ts'
import type {
  PlanEntry,
  PlannerPreferences,
  Recipe,
  ShoppingItem,
} from '../../types/planner.ts'

export type AccountScope = Readonly<{ project: string; userId: string }>

export interface SyncEntities {
  settings: ProfileSettings
  preferences: { language: Language }
  weight: WeightRecord
  food: Food & { signature?: string }
  diary: DiaryEntry
  recipe: Recipe
  plannedMeal: PlanEntry
  plannerPreferences: PlannerPreferences
  shoppingItem: ShoppingItem
}

export type SyncEntity = keyof SyncEntities
export type EntityVersion = {
  [K in SyncEntity]: {
    entity: K
    id: string
  } & ({ kind: 'upsert'; value: SyncEntities[K] } | { kind: 'delete' })
}[SyncEntity]

export type Mutation = EntityVersion & {
  operationId: string
  baseRevision: string | null
  createdAt: number
  restore?: boolean
}

export type PendingMutation = Mutation & { attempts: number; retryAt: number }
export type RemoteRecord = EntityVersion & { revision: string }
export type ChangePage = {
  records: RemoteRecord[]
  cursor: string | null
  hasMore: boolean
}

export type PushResult =
  | { kind: 'accepted'; revision: string }
  | { kind: 'conflict'; remote: RemoteRecord }
  | {
      kind: 'failed'
      reason: 'temporary' | 'session' | 'permission' | 'validation'
    }

// Bind one instance to one project and account after server verification.
// Apply must deduplicate operation IDs and compare the base revision atomically.
export interface CloudRepository {
  readonly scope: AccountScope
  apply(mutation: Mutation, signal: AbortSignal): Promise<PushResult>
  changes(
    after: string | null,
    limit: number,
    signal: AbortSignal,
  ): Promise<ChangePage>
}

export interface SyncJournal {
  readonly scope: AccountScope
  // Implement with a cross-tab lock or a durable lease in the account database.
  exclusive<T>(
    signal: AbortSignal,
    work: (checkLease?: () => void) => Promise<T>,
  ): Promise<T>
  // Return ready heads only. Later mutations to the same record wait for an
  // acknowledgment, or for the conflict to be resolved.
  pending(now: number, limit: number): Promise<readonly PendingMutation[]>
  confirm(operationId: string, revision: string): Promise<void>
  postpone(
    operationId: string,
    attempts: number,
    retryAt: number,
  ): Promise<void>
  block(
    operationId: string,
    reason: 'permission' | 'validation' | 'retry-limit',
  ): Promise<void>
  preserveConflict(operationId: string, remote: RemoteRecord): Promise<void>
  checkpoint(): Promise<string | null>
  // Commit the cursor and changes together. Preserve both versions when an
  // incoming change overlaps a pending local edit, even on another tab.
  applyPage(page: ChangePage, expectedCursor?: string | null): Promise<void>
}
