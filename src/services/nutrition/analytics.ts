import type {
  DiaryEntry,
  Nutrients,
  NutritionGoal,
  WeightRecord,
} from '../../types/nutrition.ts'
import { dayNumber, shiftDay } from '../../utils/local-date.ts'
import { summarizeDiary } from './food.ts'
import { sumNutrition } from './totals.ts'

export type WeightPeriod = 7 | 30 | 90 | 'all'

export function summarizeNutritionRange(
  entries: readonly DiaryEntry[],
  endDay: string,
  days: number,
) {
  const byDay = new Map<string, DiaryEntry[]>()
  for (const entry of entries) {
    const group = byDay.get(entry.day)
    if (group) group.push(entry)
    else byDay.set(entry.day, [entry])
  }

  const daily = Array.from({ length: days }, (_, index) => {
    const day = shiftDay(endDay, index - days + 1)
    const entriesForDay = byDay.get(day)
    return {
      day,
      consumed: entriesForDay ? summarizeDiary(entriesForDay).consumed : null,
    }
  })
  const logged = daily.flatMap(({ consumed }) =>
    consumed === null ? [] : [{ nutrients: consumed }],
  )
  const daysLogged = logged.length
  if (!daysLogged) return { daily, daysLogged, average: null }

  const sum = sumNutrition(logged)
  const average: Nutrients = {
    calories: sum.calories / daysLogged,
    proteinGrams: sum.proteinGrams / daysLogged,
    carbohydrateGrams: sum.carbohydrateGrams / daysLogged,
    fatGrams: sum.fatGrams / daysLogged,
  }
  return { daily, daysLogged, average }
}

export function weightsForPeriod(
  records: readonly WeightRecord[],
  today: string,
  period: WeightPeriod,
) {
  const start = period === 'all' ? undefined : shiftDay(today, 1 - period)
  return records
    .filter(({ day }) => day <= today && (!start || day >= start))
    .sort((a, b) => a.day.localeCompare(b.day))
}

export function summarizeWeights(records: readonly WeightRecord[]) {
  const ordered = [...records].sort((a, b) => a.day.localeCompare(b.day))
  const first = ordered[0]
  const last = ordered.at(-1)
  if (!first || !last) return null
  const { low, high } = ordered.reduce(
    (bounds, { weightKg }) => ({
      low: Math.min(bounds.low, weightKg),
      high: Math.max(bounds.high, weightKg),
    }),
    { low: first.weightKg, high: first.weightKg },
  )
  return {
    start: first.weightKg,
    current: last.weightKg,
    change: last.weightKg - first.weightKg,
    low,
    high,
    count: ordered.length,
    spanDays: dayNumber(last.day) - dayNumber(first.day),
  }
}

export function goalTrend(
  stats: ReturnType<typeof summarizeWeights>,
  goal: NutritionGoal,
) {
  if (!stats || stats.count < 3 || stats.spanDays < 14) return 'observe'
  const change = stats.change
  const aligned =
    goal === 'maintenance'
      ? Math.abs(change) <= 0.5
      : goal === 'weight-loss'
        ? change <= -0.5
        : change >= 0.5
  return aligned ? 'aligned' : 'observe'
}
