import { useLocale } from '../../i18n/useLocale'
import { useState } from 'react'
import { Card } from '../../components/ui/Card'
import { calculatePortion } from '../../services/nutrition/food'
import { useNutritionRepository } from '../../app/nutrition-context'
import type { DiaryEntry, MealSlot } from '../../types/nutrition'
import { reportDevelopmentError } from '../../utils/development-diagnostics'

export function DiaryMeal({
  slot,
  entries,
  onAdd,
  onEdit,
  onDeleted,
}: {
  slot: MealSlot
  entries: DiaryEntry[]
  onAdd: () => void
  onEdit: (id: string) => void
  onDeleted: (id: string) => void
}) {
  const { t, foodName, number: formatNumber } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const [confirmId, setConfirmId] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  async function remove(id: string) {
    setDeleting(true)
    setError('')
    try {
      await nutritionRepository.deleteEntry(id)
      setConfirmId(undefined)
      onDeleted(id)
    } catch (issue) {
      reportDevelopmentError('diary.delete', issue)
      setError('errors.deleteEntry')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Card className="diary-meal" aria-labelledby={`diary-${slot}`}>
      <header className="card-heading">
        <h2 id={`diary-${slot}`}>{t(`meals.${slot}`)}</h2>
        <button
          type="button"
          className="text-link"
          aria-label={t('diary.addToMeal', { meal: t(`meals.${slot}`) })}
          onClick={onAdd}
        >
          {t('diary.addFood')}
        </button>
      </header>
      {entries.length === 0 && (
        <p className="field-hint">{t('diary.noFood')}</p>
      )}
      <ul className="diary-entries">
        {entries.map((entry) => {
          const { calories } = calculatePortion(
            entry.food.per100g,
            entry.portionGrams,
          )
          return (
            <li key={entry.id}>
              <div>
                <strong>{foodName(entry.food)}</strong>
                <p className="field-hint">
                  {formatNumber(entry.portionGrams)} {t('common.g')} ·{' '}
                  {formatNumber(calories)} {t('common.kcal')}
                </p>
              </div>
              {confirmId === entry.id ? (
                <div
                  className="entry-actions"
                  role="group"
                  aria-label={t('diary.confirmNamed', {
                    name: foodName(entry.food),
                  })}
                >
                  <button
                    type="button"
                    className="action action-secondary"
                    disabled={deleting}
                    onClick={() => {
                      setConfirmId(undefined)
                      setError('')
                    }}
                  >
                    {t('common.keep')}
                  </button>
                  <button
                    type="button"
                    className="action"
                    disabled={deleting}
                    onClick={() => void remove(entry.id)}
                  >
                    {t(deleting ? 'common.deleting' : 'common.confirmDelete')}
                  </button>
                </div>
              ) : (
                <div className="entry-actions">
                  <button
                    type="button"
                    className="action action-secondary"
                    aria-label={t('diary.editNamed', {
                      name: foodName(entry.food),
                    })}
                    disabled={deleting}
                    onClick={() => onEdit(entry.id)}
                  >
                    {t('common.edit')}
                  </button>
                  <button
                    type="button"
                    className="action action-secondary"
                    aria-label={t('diary.deleteNamed', {
                      name: foodName(entry.food),
                    })}
                    disabled={deleting}
                    onClick={() => {
                      setConfirmId(entry.id)
                      setError('')
                    }}
                  >
                    {t('common.delete')}
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {error && (
        <p className="form-error" role="alert">
          {t(error)}
        </p>
      )}
    </Card>
  )
}
