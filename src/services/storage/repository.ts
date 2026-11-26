import type {
  DiaryEntry,
  DiaryEntryInput,
  Food,
  Language,
  MealAddress,
  ProfileSettings,
  UserProfile,
  WeightRecord,
} from '../../types/nutrition.ts'
import type {
  PlanEntry,
  PlannerPreferences,
  Recipe,
  ShoppingItem,
} from '../../types/planner.ts'
import type { PlannerRepository } from './planner-repository.ts'
import type { GoalSelection } from '../nutrition/goal-targets.ts'

export interface NutritionRepository {
  readonly planner: PlannerRepository
  exportData(): Promise<{
    schema: string
    version: number
    exportedAt: string
    settings: ProfileSettings | null
    preferences: { language: Language } | null
    foods: Food[]
    diary: DiaryEntry[]
    weights: WeightRecord[]
    recipes: Recipe[]
    mealPlan: PlanEntry[]
    plannerPreferences: PlannerPreferences
    shopping: ShoppingItem[]
  }>
  getSettings(): Promise<ProfileSettings | undefined>
  getProfileSetup(): Promise<{
    settings: ProfileSettings | undefined
    needsSetup: boolean
  }>
  restoreSettings(settings: ProfileSettings): Promise<boolean>
  saveProfile(
    profile: UserProfile,
    expected?: ProfileSettings | null,
    selection?: GoalSelection,
  ): Promise<void>
  saveGoalSelection(
    selection: GoalSelection,
    expected?: ProfileSettings,
  ): Promise<void>
  getLanguage(): Promise<Language | undefined>
  setLanguage(language: Language): Promise<void>
  listFoods(): Promise<Food[]>
  setFavorite(foodId: string, favorite: boolean): Promise<void>
  listDiary(day: string): Promise<DiaryEntry[]>
  listDiaryRange(from: string, to: string): Promise<DiaryEntry[]>
  saveEntry(input: DiaryEntryInput, id?: string): Promise<void>
  deleteEntry(id: string): Promise<void>
  listMeal(address: MealAddress): Promise<DiaryEntry[]>
  copyMeal(
    source: MealAddress,
    destination: MealAddress,
    preview: readonly DiaryEntry[],
  ): Promise<{ added: number; skipped: number }>
  listWeights(): Promise<WeightRecord[]>
  saveWeight(record: WeightRecord, originalDay?: string): Promise<void>
  deleteWeight(day: string): Promise<void>
  observe<T>(
    query: () => Promise<T>,
    onValue: (value: T) => void,
    onError: () => void,
  ): () => void
}
