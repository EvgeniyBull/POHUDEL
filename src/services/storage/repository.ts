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
import type { PlannerRepository } from './planner-repository.ts'

export interface NutritionRepository {
  readonly planner: PlannerRepository
  getSettings(): Promise<ProfileSettings | undefined>
  saveProfile(profile: UserProfile, expected?: UserProfile): Promise<void>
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
