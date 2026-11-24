import { useLocale } from '../../i18n/useLocale'
import { targetPercentage } from '../../services/nutrition/totals'
import type { Nutrients } from '../../types/nutrition'

export const nutrientKeys = [
  'calories',
  'proteinGrams',
  'carbohydrateGrams',
  'fatGrams',
] as const
export const nutrientLabels = {
  calories: 'diary.calories',
  proteinGrams: 'dashboard.protein',
  carbohydrateGrams: 'dashboard.carbs',
  fatGrams: 'dashboard.fat',
} as const

export function NutrientValues({
  nutrients,
  target,
  includeCalories = true,
}: {
  nutrients: Nutrients
  target?: Nutrients | null
  includeCalories?: boolean
}) {
  const { t, number } = useLocale()
  return (
    <dl className="diary-totals">
      {nutrientKeys.map((key) => {
        if (key === 'calories' && !includeCalories) return null
        const percentage = target
          ? targetPercentage(nutrients[key], target[key])
          : null
        return (
          <div key={key}>
            <dt>{t(nutrientLabels[key])}</dt>
            <dd>
              {number(nutrients[key])}{' '}
              {t(key === 'calories' ? 'common.kcal' : 'common.g')}
            </dd>
            {percentage !== null && (
              <dd className="field-hint">
                {t('common.percent', { value: number(Math.round(percentage)) })}{' '}
                {t('diary.reached')}
              </dd>
            )}
          </div>
        )
      })}
    </dl>
  )
}
