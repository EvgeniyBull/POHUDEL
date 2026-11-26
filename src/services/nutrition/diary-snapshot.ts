import type { DiaryEntry } from '../../types/nutrition.ts'

export function sameDiary(first: DiaryEntry, second: DiaryEntry) {
  function fields(entry: DiaryEntry) {
    const { food } = entry
    return [
      entry.day,
      entry.slot,
      entry.portionGrams,
      entry.copiedFrom,
      entry.planEntryId,
      food.id,
      food.name,
      food.source,
      food.localizedName?.en,
      food.localizedName?.ru,
      food.per100g.calories,
      food.per100g.proteinGrams,
      food.per100g.fatGrams,
      food.per100g.carbohydrateGrams,
    ]
  }
  const compared = fields(second)
  return fields(first).every((value, index) => value === compared[index])
}
