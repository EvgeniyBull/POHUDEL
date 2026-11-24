import { Select } from '../../components/ui/Select'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Card } from '../../components/ui/Card'
import { DatePicker } from '../../components/ui/DatePicker'
import { useLocale } from '../../i18n/useLocale'
import {
  calculatePortion,
  isMealSlot,
  mealSlots,
} from '../../services/nutrition/food'
import { useNutritionRepository } from '../../app/nutrition-context'
import type { DiaryEntry, MealAddress } from '../../types/nutrition'
import { DomainError } from '../../utils/DomainError'
import { assertDiaryDay, shiftDay } from '../../utils/local-date'

interface Preview {
  source: MealAddress
  destination: MealAddress
  entries: DiaryEntry[]
}

function address(fields: FormData, key: 'source' | 'destination'): MealAddress {
  const day = String(fields.get(`${key}-day`) ?? '')
  const slot = String(fields.get(`${key}-slot`) ?? '')
  assertDiaryDay(day)
  if (!isMealSlot(slot)) throw new DomainError('errors.meal', 'Select a meal.')
  return { day, slot }
}

export function CopyMeal({
  day,
  today,
  onCancel,
  onCopied,
}: {
  day: string
  today: string
  onCancel: () => void
  onCopied: (day: string, result: { added: number; skipped: number }) => void
}) {
  const { t, number, foodName, errorText } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const [preview, setPreview] = useState<Preview>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError(undefined)
    try {
      const fields = new FormData(event.currentTarget)
      const source = address(fields, 'source')
      const destination = address(fields, 'destination')
      if (source.day === destination.day && source.slot === destination.slot) {
        throw new DomainError('errors.copySame', 'Choose another destination.')
      }
      setPending(true)
      if (
        preview &&
        JSON.stringify([source, destination]) ===
          JSON.stringify([preview.source, preview.destination])
      ) {
        const result = await nutritionRepository.copyMeal(
          source,
          destination,
          preview.entries,
        )
        onCopied(destination.day, result)
      } else {
        setPreview({
          source,
          destination,
          entries: await nutritionRepository.listMeal(source),
        })
      }
    } catch (issue) {
      setError(issue)
      setPreview(undefined)
    } finally {
      setPending(false)
    }
  }

  return (
    <Card className="form-card">
      <h2>{t('diary.copy')}</h2>
      <form
        noValidate
        className="data-form"
        onSubmit={(event) => void submit(event)}
      >
        <fieldset disabled={pending} className="data-form form-body">
          {(['source', 'destination'] as const).map((key) => (
            <fieldset key={key} className="form-field">
              <legend>{t(`diary.${key}`)}</legend>
              <div className="form-columns">
                <DatePicker
                  label={t('common.date')}
                  name={`${key}-day`}
                  max={today}
                  defaultValue={
                    key === 'source' && day > '0001-01-01'
                      ? shiftDay(day, -1)
                      : day
                  }
                  onChange={() => {
                    setPreview(undefined)
                    setError(undefined)
                  }}
                />
                <Select
                  label={t('diary.meal')}
                  name={`${key}-slot`}
                  defaultValue="breakfast"
                  onChange={() => {
                    setPreview(undefined)
                    setError(undefined)
                  }}
                  options={mealSlots.map((value) => ({
                    value,
                    label: t(`meals.${value}`),
                  }))}
                />
              </div>
            </fieldset>
          ))}
        </fieldset>
        {preview && (
          <div className="form-summary" aria-live="polite">
            {preview.entries.length ? (
              <>
                <strong>
                  {t('common.recordCount', { count: preview.entries.length })}
                </strong>
                <ul className="copy-list">
                  {preview.entries.map((entry) => (
                    <li key={entry.id}>
                      {foodName(entry.food)} · {number(entry.portionGrams)}{' '}
                      {t('common.g')} ·{' '}
                      {number(
                        calculatePortion(entry.food.per100g, entry.portionGrams)
                          .calories,
                      )}{' '}
                      {t('common.kcal')}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>{t('diary.copyEmpty')}</p>
            )}
          </div>
        )}
        {error !== undefined && (
          <p role="alert" className="form-error">
            {errorText(error, 'errors.copy')}
          </p>
        )}
        <div className="form-actions">
          <button
            className="action action-secondary"
            type="button"
            disabled={pending}
            onClick={onCancel}
          >
            {t('common.cancel')}
          </button>
          <button
            className="action"
            type="submit"
            disabled={pending || preview?.entries.length === 0}
          >
            {t(
              pending
                ? 'common.saving'
                : preview
                  ? 'diary.copyConfirm'
                  : 'diary.copyPreview',
            )}
          </button>
        </div>
      </form>
    </Card>
  )
}
