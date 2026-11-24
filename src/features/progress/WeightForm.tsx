import { useEffect, useRef, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { DatePicker } from '../../components/ui/DatePicker'
import { useLocale } from '../../i18n/useLocale'
import { useNutritionRepository } from '../../app/nutrition-context'
import type { WeightRecord } from '../../types/nutrition'
import { parseDecimal } from '../../utils/decimal'

export function WeightForm({
  initial,
  today,
  onSaved,
  onCancel,
}: {
  initial?: WeightRecord
  today: string
  onSaved: () => void
  onCancel: () => void
}) {
  const { t, errorText } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])

  return (
    <Card className="form-card">
      <h2 tabIndex={-1} ref={heading}>
        {t(initial ? 'progress.editWeight' : 'progress.addWeight')}
      </h2>
      <form
        noValidate
        className="data-form"
        onSubmit={async (event) => {
          event.preventDefault()
          if (pending) return
          const data = new FormData(event.currentTarget)
          setError(undefined)
          setPending(true)
          try {
            await nutritionRepository.saveWeight(
              {
                day: String(data.get('day') ?? ''),
                weightKg: parseDecimal(String(data.get('weight') ?? '')),
                note: String(data.get('note') ?? ''),
              },
              initial?.day,
            )
            onSaved()
          } catch (issue) {
            setError(issue)
          } finally {
            setPending(false)
          }
        }}
      >
        <fieldset className="form-columns form-body" disabled={pending}>
          <DatePicker
            label={t('common.date')}
            name="day"
            max={today}
            defaultValue={initial?.day ?? today}
          />
          <label className="form-field">
            <span>
              {t('progress.weight')} ({t('common.kg')})
            </span>
            <input
              name="weight"
              inputMode="decimal"
              defaultValue={initial?.weightKg}
              required
            />
          </label>
        </fieldset>
        <label className="form-field">
          <span>{t('progress.note')}</span>
          <textarea
            name="note"
            rows={2}
            maxLength={140}
            defaultValue={initial?.note}
            disabled={pending}
          />
        </label>
        {error !== undefined && (
          <p role="alert" className="form-error">
            {errorText(error, 'errors.weightSave')}
          </p>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="action action-secondary"
            disabled={pending}
            onClick={onCancel}
          >
            {t('common.cancel')}
          </button>
          <button type="submit" className="action" disabled={pending}>
            {t(pending ? 'common.saving' : 'progress.saveWeight')}
          </button>
        </div>
      </form>
    </Card>
  )
}
