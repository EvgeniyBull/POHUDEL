export type NutritionGoal = 'weight-loss' | 'maintenance' | 'weight-gain'
export type Activity = 'sedentary' | 'light' | 'moderate' | 'very' | 'extreme'
export type FormulaSex = 'male' | 'female'
export type TargetPreference = 'standard' | 'tracking-only'
export type WeeklyRate = 0 | 0.1 | 0.25 | 0.5
export type Language = 'en' | 'ru'

export interface UserProfile {
  sex: FormulaSex
  age: number
  heightCm: number
  weightKg: number
  activity: Activity
  goal: NutritionGoal
  weeklyRateKg: WeeklyRate
  targetPreference: TargetPreference
}

export interface Nutrients {
  calories: number
  proteinGrams: number
  fatGrams: number
  carbohydrateGrams: number
}

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snacks'

export interface Meal {
  slot: MealSlot
  foods: readonly Food[]
  nutrients: Nutrients
}

export type TargetPlan =
  | {
      kind: 'tracking-only'
      reason: 'age' | 'preference' | 'low-weight' | 'energy' | 'none'
    }
  | {
      kind: 'calculated'
      nutrients: Nutrients
      bmr: number
      tdee: number
      rateLimited: boolean
    }
  | { kind: 'custom'; nutrients: Nutrients }

export type GoalMode = 'automatic' | 'custom' | 'none'

export interface GoalConfiguration {
  mode: GoalMode
  custom?: Nutrients
  history: { from: string; nutrients: Nutrients | null }[]
}

export interface ProfileSettings {
  profile: UserProfile | null
  plan: TargetPlan
  goals?: GoalConfiguration
}

export interface Food {
  id: string
  name: string
  per100g: Nutrients
  source: 'usda' | 'custom' | 'recipe'
  localizedName?: Partial<Record<Language, string>>
  favorite?: boolean
  lastUsedAt?: number
}

export type FoodSelection =
  { foodId: string } | { name: string; per100g: Nutrients }

export interface DiaryEntry {
  id: string
  day: string
  slot: MealSlot
  food: Food
  portionGrams: number
  copiedFrom?: string
  planEntryId?: string
}

export interface MealAddress {
  day: string
  slot: MealSlot
}

export interface DiaryEntryInput {
  day: string
  slot: MealSlot
  portionGrams: number
  food: FoodSelection
}

export interface WeightRecord {
  day: string
  weightKg: number
  note?: string
}
