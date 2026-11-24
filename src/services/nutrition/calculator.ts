import type {
  Activity,
  Nutrients,
  TargetPlan,
  UserProfile,
} from '../../types/nutrition.ts'
import {
  activities,
  assertActivity,
  assertMeasurements,
  assertProfile,
} from './profile.ts'

const minimumDailyCalories = 1500
const kcalPerKgEstimate = 7700

export function calculateBmr(
  profile: Pick<UserProfile, 'sex' | 'age' | 'heightCm' | 'weightKg'>,
) {
  assertMeasurements(profile)
  return (
    10 * profile.weightKg +
    6.25 * profile.heightCm -
    5 * profile.age +
    (profile.sex === 'male' ? 5 : -161)
  )
}

export function calculateTdee(bmr: number, activity: Activity) {
  assertActivity(activity)
  if (!Number.isFinite(bmr) || bmr <= 0)
    throw new Error('Resting energy must be positive.')
  return bmr * activities[activity]
}

export function calculateMacros(calories: number): Nutrients {
  if (!Number.isSafeInteger(calories) || calories < 100) {
    throw new Error('A macro target requires at least 100 whole calories.')
  }

  // Round fat to the nearest whole-gram amount whose energy leaves a multiple of 4 kcal.
  const fatRemainder = calories % 4
  const fatGrams =
    fatRemainder +
    4 * Math.max(0, Math.round(((calories * 0.3) / 9 - fatRemainder) / 4))
  const proteinGrams = Math.round((calories * 0.25) / 4)
  const carbohydrateGrams = (calories - 9 * fatGrams - 4 * proteinGrams) / 4
  return { calories, proteinGrams, fatGrams, carbohydrateGrams }
}

export function calculateNutritionPlan(profile: UserProfile): TargetPlan {
  assertProfile(profile)
  if (profile.age < 18) return { kind: 'tracking-only', reason: 'age' }
  if (profile.targetPreference === 'tracking-only')
    return { kind: 'tracking-only', reason: 'preference' }

  const bmr = calculateBmr(profile)
  if (bmr <= 0) return { kind: 'tracking-only', reason: 'energy' }

  const tdee = calculateTdee(bmr, profile.activity)
  if (tdee < minimumDailyCalories)
    return { kind: 'tracking-only', reason: 'energy' }

  const minimumLossWeight = 18.5 * (profile.heightCm / 100) ** 2
  const losing = profile.goal === 'weight-loss'
  if (losing && profile.weightKg <= minimumLossWeight)
    return { kind: 'tracking-only', reason: 'low-weight' }

  const requestedAdjustment = (profile.weeklyRateKg * kcalPerKgEstimate) / 7
  const weightBasedAdjustment =
    (profile.weightKg * 0.005 * kcalPerKgEstimate) / 7
  const maximumAdjustment = losing
    ? Math.min(
        500,
        tdee * 0.2,
        tdee - Math.max(bmr, minimumDailyCalories),
        ((profile.weightKg - minimumLossWeight) * kcalPerKgEstimate) / 7,
      )
    : Math.min(350, tdee * 0.15)
  const adjustment = Math.min(
    requestedAdjustment,
    weightBasedAdjustment,
    maximumAdjustment,
  )
  const calories =
    profile.goal === 'maintenance'
      ? Math.round(tdee)
      : losing
        ? Math.ceil(tdee - adjustment)
        : Math.floor(tdee + adjustment)

  if (losing && calories >= tdee)
    return { kind: 'tracking-only', reason: 'energy' }

  return {
    kind: 'calculated',
    bmr,
    tdee,
    nutrients: calculateMacros(calories),
    rateLimited: adjustment < requestedAdjustment,
  }
}
