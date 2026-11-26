import type { ProfileSettings } from '../../types/nutrition.ts'
import type { AccountCloudRepository } from './cloud-repository.ts'
import { goalMode } from '../nutrition/goal-targets.ts'
import type { PlanEntry, Recipe } from '../../types/planner.ts'

export type SettingsRecords = Awaited<
  ReturnType<AccountCloudRepository['readSettings']>
>

export function settingsRevision(records: SettingsRecords) {
  return groupRevision([records.profile, records.target, records.preferences])
}

export function groupRevision(
  rows: readonly ({ revision: string; change_seq: string } | null)[],
) {
  const latest = rows.reduce((max, row) => {
    const change = BigInt(row?.change_seq ?? '0')
    return change > max ? change : max
  }, 0n)
  return [latest.toString(), ...rows.map((row) => row?.revision ?? '0')].join(
    ':',
  )
}

export function sameRecipe(first: Recipe, second: Recipe) {
  function normalizedRecipe(value: Recipe) {
    const { updatedAt: unused, ...data } = value
    void unused
    return {
      ...data,
      photo: value.photo?.kind === 'upload' ? undefined : value.photo,
    }
  }
  return sameSyncValue(normalizedRecipe(first), normalizedRecipe(second))
}

export function samePlannedMeal(first: PlanEntry, second: PlanEntry) {
  const { recipe: a, ...left } = first
  const { recipe: b, ...right } = second
  return (
    sameSyncValue(left, right) &&
    sameRecipe({ ...a, favorite: false }, { ...b, favorite: false })
  )
}

export function compareRevision(first: string, second: string) {
  const left = first.split(':')
  const right = second.split(':')
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const a = BigInt(left[index] ?? '0')
    const b = BigInt(right[index] ?? '0')
    if (a !== b) return a > b ? 1 : -1
  }
  return 0
}

function normalized(settings: ProfileSettings) {
  const mode =
    !settings.goals &&
    settings.plan.kind === 'tracking-only' &&
    settings.plan.reason !== 'none'
      ? 'automatic'
      : goalMode(settings)
  return {
    profile: settings.profile,
    plan: settings.plan,
    goals: {
      mode,
      history: settings.goals?.history ?? [],
      custom:
        settings.plan.kind === 'custom'
          ? settings.plan.nutrients
          : settings.goals?.custom,
    },
  }
}

export function sameSyncValue(first: unknown, second: unknown): boolean {
  if (Object.is(first, second)) return true
  if (Array.isArray(first) || Array.isArray(second)) {
    return (
      Array.isArray(first) &&
      Array.isArray(second) &&
      first.length === second.length &&
      first.every((value, index) => sameSyncValue(value, second[index]))
    )
  }
  if (
    typeof first !== 'object' ||
    first === null ||
    typeof second !== 'object' ||
    second === null
  )
    return false
  const keys = Object.keys(first).filter(
    (key) => Reflect.get(first, key) !== undefined,
  )
  return (
    keys.length ===
      Object.keys(second).filter(
        (key) => Reflect.get(second, key) !== undefined,
      ).length &&
    keys.every(
      (key) =>
        Object.hasOwn(second, key) &&
        sameSyncValue(Reflect.get(first, key), Reflect.get(second, key)),
    )
  )
}

export function sameSettings(first: ProfileSettings, second: ProfileSettings) {
  return sameSyncValue(normalized(first), normalized(second))
}

export function hasConfiguredSettings(value: ProfileSettings) {
  return (
    value.profile !== null ||
    value.plan.kind !== 'tracking-only' ||
    value.plan.reason !== 'none' ||
    !!value.goals?.custom ||
    !!value.goals?.history.length
  )
}

export function mergeGoalHistory(
  local: ProfileSettings,
  remote: ProfileSettings,
) {
  const profile = local.profile ?? remote.profile
  if (!remote.goals?.history.length) return { ...local, profile }
  const goals = normalized(local).goals
  const days = new Map(remote.goals.history.map((entry) => [entry.from, entry]))
  for (const entry of goals.history) days.set(entry.from, entry)
  return {
    ...local,
    profile,
    goals: {
      ...goals,
      history: [...days.values()].sort((a, b) => a.from.localeCompare(b.from)),
    },
  }
}
