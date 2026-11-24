import { DomainError } from '../../utils/DomainError.ts'
import type {
  Activity,
  NutritionGoal,
  UserProfile,
  WeeklyRate,
} from '../../types/nutrition.ts'

export const activities: Record<Activity, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very: 1.725,
  extreme: 1.9,
}

export const goals = ['weight-loss', 'maintenance', 'weight-gain'] as const

export const changeRates = [0.1, 0.25, 0.5] as const

export function inRange(value: number, min: number, max: number) {
  return Number.isFinite(value) && value >= min && value <= max
}

export function assertWeight(weightKg: number) {
  if (!inRange(weightKg, 10, 500))
    throw new DomainError('errors.weight', 'Enter a weight from 10 to 500 kg.')
}

export function assertMeasurements(
  profile: Pick<UserProfile, 'sex' | 'age' | 'heightCm' | 'weightKg'>,
) {
  if (profile.sex !== 'male' && profile.sex !== 'female')
    throw new DomainError('errors.sex', 'Select a formula input.')
  if (!Number.isInteger(profile.age) || !inRange(profile.age, 1, 120)) {
    throw new DomainError(
      'errors.age',
      'Enter an age from 1 to 120 in whole years.',
    )
  }
  if (!inRange(profile.heightCm, 50, 250))
    throw new DomainError('errors.height', 'Enter a height from 50 to 250 cm.')
  assertWeight(profile.weightKg)
}

export function assertActivity(activity: Activity) {
  if (!Object.hasOwn(activities, activity))
    throw new DomainError('errors.activity', 'Select an activity level.')
}

export function assertGoal(goal: NutritionGoal, weeklyRateKg: WeeklyRate) {
  if (!goals.includes(goal))
    throw new DomainError('errors.goal', 'Select a goal.')
  if (
    goal === 'maintenance'
      ? weeklyRateKg !== 0
      : !changeRates.some((rate) => rate === weeklyRateKg)
  ) {
    throw new DomainError('errors.rate', 'Select a supported weekly rate.')
  }
}

export function assertTargetPreference(
  preference: UserProfile['targetPreference'],
) {
  if (preference !== 'standard' && preference !== 'tracking-only') {
    throw new DomainError('errors.safety', 'Select a target safety option.')
  }
}

export function assertProfile(profile: UserProfile) {
  assertMeasurements(profile)
  assertActivity(profile.activity)
  assertGoal(profile.goal, profile.weeklyRateKg)
  assertTargetPreference(profile.targetPreference)
}
