import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  ProfileSettings,
  TargetPlan,
  UserProfile,
} from '../../types/nutrition.ts'
import { activities, assertProfile, goals } from '../nutrition/profile.ts'
import type { Database, Tables } from './database.types.ts'

type SettingsRow = Omit<Tables<'nutrition_profiles'>, 'change_seq'> & {
  target: Omit<Tables<'nutrition_targets'>, 'change_seq'> | null
}

function validAmount(amount: number | null): amount is number {
  return typeof amount === 'number' && Number.isFinite(amount) && amount >= 0
}

export function mapCloudProfile(
  row: SettingsRow,
  expectedOwner: string,
): ProfileSettings & { profile: UserProfile } {
  const target = row.target
  if (
    row.owner_id !== expectedOwner ||
    row.deleted_at !== null ||
    target?.owner_id !== expectedOwner ||
    target.deleted_at !== null
  )
    throw new Error(
      'Cloud profile and targets must both belong to the active account',
    )

  return { profile: mapProfileRow(row), plan: mapTargetRow(target) }
}

export function mapProfileRow(
  row: Pick<
    Tables<'nutrition_profiles'>,
    | 'sex'
    | 'age'
    | 'height_cm'
    | 'weight_kg'
    | 'activity'
    | 'goal'
    | 'weekly_rate_kg'
    | 'target_preference'
  >,
): UserProfile {
  const activity = Object.keys(activities).find(
    (value): value is UserProfile['activity'] =>
      Object.hasOwn(activities, value) && value === row.activity,
  )
  const goal = goals.find((value) => value === row.goal)
  const rate = ([0, 0.1, 0.25, 0.5] as const).find(
    (value) => value === row.weekly_rate_kg,
  )
  if (
    !activity ||
    !goal ||
    rate === undefined ||
    (row.sex !== 'male' && row.sex !== 'female') ||
    (row.target_preference !== 'standard' &&
      row.target_preference !== 'tracking-only')
  )
    throw new Error('Invalid cloud profile')
  const profile: UserProfile = {
    sex: row.sex,
    age: row.age,
    heightCm: row.height_cm,
    weightKg: row.weight_kg,
    activity,
    goal,
    weeklyRateKg: rate,
    targetPreference: row.target_preference,
  }
  assertProfile(profile)
  return profile
}

export function mapTargetRow(
  target: Pick<
    Tables<'nutrition_targets'>,
    | 'kind'
    | 'reason'
    | 'calories'
    | 'protein_grams'
    | 'fat_grams'
    | 'carbohydrate_grams'
    | 'bmr'
    | 'tdee'
    | 'rate_limited'
  >,
): TargetPlan {
  if (target.kind === 'tracking-only') {
    const reason = target.reason
    if (
      reason !== 'age' &&
      reason !== 'preference' &&
      reason !== 'low-weight' &&
      reason !== 'energy' &&
      reason !== 'none'
    )
      throw new Error('Invalid cloud target reason')
    return { kind: 'tracking-only', reason }
  }
  if (
    !validAmount(target.calories) ||
    !validAmount(target.protein_grams) ||
    !validAmount(target.fat_grams) ||
    !validAmount(target.carbohydrate_grams)
  )
    throw new Error('Invalid cloud nutrition amounts')
  const nutrients = {
    calories: target.calories,
    proteinGrams: target.protein_grams,
    fatGrams: target.fat_grams,
    carbohydrateGrams: target.carbohydrate_grams,
  }
  if (target.kind === 'custom') return { kind: 'custom', nutrients }
  if (
    target.kind !== 'calculated' ||
    !validAmount(target.bmr) ||
    target.bmr === 0 ||
    !validAmount(target.tdee) ||
    target.tdee === 0 ||
    typeof target.rate_limited !== 'boolean'
  )
    throw new Error('Invalid cloud nutrition targets')

  return {
    kind: 'calculated',
    bmr: target.bmr,
    tdee: target.tdee,
    rateLimited: target.rate_limited,
    nutrients,
  }
}

export async function readCloudProfile(
  client: SupabaseClient<Database>,
  owner: string,
  signal: AbortSignal,
): Promise<(ProfileSettings & { profile: UserProfile }) | undefined> {
  signal.throwIfAborted()
  const { data, error } = await client
    .from('nutrition_profiles')
    .select('*, target:nutrition_targets!nutrition_targets_owner_id_fkey1(*)')
    .eq('owner_id', owner)
    .is('deleted_at', null)
    .abortSignal(signal)
    .maybeSingle()
  signal.throwIfAborted()
  if (error) throw error
  return data ? mapCloudProfile(data, owner) : undefined
}
