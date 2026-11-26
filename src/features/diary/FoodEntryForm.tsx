import { Select } from '../../components/ui/Select'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  NutrientValues,
  nutrientKeys,
  nutrientLabels,
} from '../../components/shared/NutrientValues'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'
import {
  assertDiaryEntry,
  calculatePortion,
  isMealSlot,
  mealSlots,
} from '../../services/nutrition/food'
import { useNutritionRepository } from '../../app/nutrition-context'
import type {
  DiaryEntry,
  DiaryEntryInput,
  Food,
  FoodSelection,
  MealSlot,
  Nutrients,
} from '../../types/nutrition'
import { parseDecimal } from '../../utils/decimal'
import { DomainError } from '../../utils/DomainError'
import { reportDevelopmentError } from '../../utils/development-diagnostics'
import { FoodPicker } from './FoodPicker'

function customDraft(food?: Food) {
  return {
    name: food?.name ?? '',
    calories: food ? String(food.per100g.calories) : '',
    proteinGrams: food ? String(food.per100g.proteinGrams) : '',
    fatGrams: food ? String(food.per100g.fatGrams) : '',
    carbohydrateGrams: food ? String(food.per100g.carbohydrateGrams) : '',
  }
}

function readNutrients(draft: ReturnType<typeof customDraft>): Nutrients {
  return {
    calories: parseDecimal(draft.calories),
    proteinGrams: parseDecimal(draft.proteinGrams),
    fatGrams: parseDecimal(draft.fatGrams),
    carbohydrateGrams: parseDecimal(draft.carbohydrateGrams),
  }
}

export function FoodEntryForm({
  day,
  initialSlot,
  entry,
  onSaved,
  onCancel,
}: {
  day: string
  initialSlot: MealSlot
  entry?: DiaryEntry
  onSaved: () => void
  onCancel: () => void
}) {
  const { t, errorText } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const [mode, setMode] = useState<'catalog' | 'custom'>('catalog')
  const [selected, setSelected] = useState(entry?.food)
  const [custom, setCustom] = useState(() => customDraft(entry?.food))
  const [slot, setSlot] = useState(entry?.slot ?? initialSlot)
  const [portion, setPortion] = useState(
    entry ? String(entry.portionGrams) : '',
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>()
  const heading = useRef<HTMLHeadingElement>(null)
  const portionField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    heading.current?.scrollIntoView({ block: 'nearest' })
    heading.current?.focus({ preventScroll: true })
  }, [])

  const per100g = mode === 'catalog' ? selected?.per100g : readNutrients(custom)
  const portionGrams = parseDecimal(portion)
  const food: FoodSelection | undefined =
    mode === 'catalog'
      ? selected && { foodId: selected.id }
      : { name: custom.name, per100g: readNutrients(custom) }

  function buildEntry(): DiaryEntryInput {
    if (!food) throw new DomainError('errors.food', 'Select a food.')
    const input = { day, slot, portionGrams, food }
    assertDiaryEntry(input)
    return input
  }

  function previewServing() {
    if (!per100g) return undefined
    try {
      // Allow preview while the user is still naming a custom food.
      const selection =
        mode === 'custom' ? { name: custom.name || '-', per100g } : food
      if (!selection) return undefined
      assertDiaryEntry({ day, slot, portionGrams, food: selection })
      return calculatePortion(per100g, portionGrams)
    } catch {
      return undefined
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setError(undefined)
    try {
      const input = buildEntry()
      setSaving(true)
      await nutritionRepository.saveEntry(input, entry?.id)
      onSaved()
    } catch (issue) {
      reportDevelopmentError('diary.save', issue)
      setError(issue)
    } finally {
      setSaving(false)
    }
  }

  const preview = previewServing()
  return (
    <Card className="form-card">
      <h2 ref={heading} tabIndex={-1}>
        {t(entry ? 'diary.editEntry' : 'diary.addEntry')}
      </h2>
      <div
        className="segmented mode-actions"
        role="group"
        aria-label={t('diary.foodSource')}
      >
        <button
          type="button"
          className="action action-secondary"
          aria-pressed={mode === 'catalog'}
          onClick={() => {
            setMode('catalog')
            setError(undefined)
          }}
        >
          {t('diary.available')}
        </button>
        <button
          type="button"
          className="action action-secondary"
          aria-pressed={mode === 'custom'}
          onClick={() => {
            setMode('custom')
            setError(undefined)
          }}
        >
          {t('diary.custom')}
        </button>
      </div>
      <form
        className="data-form"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <fieldset disabled={saving} className="data-form form-body">
          {mode === 'catalog' ? (
            <FoodPicker
              selected={selected}
              onPick={(next) => {
                setSelected(next)
                setCustom(customDraft(next))
                setError(undefined)
                portionField.current?.focus()
              }}
            />
          ) : (
            <>
              <label className="form-field">
                <span>{t('diary.foodName')}</span>
                <input
                  required
                  maxLength={100}
                  value={custom.name}
                  onChange={(event) =>
                    setCustom({ ...custom, name: event.target.value })
                  }
                />
              </label>
              <fieldset className="form-field">
                <legend>{t('diary.per100')}</legend>
                <div className="form-columns">
                  {nutrientKeys.map((key) => (
                    <label className="form-field" key={key}>
                      <span>
                        {t(nutrientLabels[key])} (
                        {t(key === 'calories' ? 'common.kcal' : 'common.g')})
                      </span>
                      <input
                        required
                        inputMode="decimal"
                        value={custom[key]}
                        onChange={(event) =>
                          setCustom({ ...custom, [key]: event.target.value })
                        }
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          <div className="form-columns">
            <Select
              label={t('diary.meal')}
              value={slot}
              onChange={(value) => {
                if (isMealSlot(value)) setSlot(value)
              }}
              options={mealSlots.map((value) => ({
                value,
                label: t(`meals.${value}`),
              }))}
            />
            <label className="form-field">
              <span>
                {t('diary.portion')} ({t('common.g')})
              </span>
              <input
                ref={portionField}
                required
                inputMode="decimal"
                value={portion}
                onChange={(event) => setPortion(event.target.value)}
              />
            </label>
          </div>
        </fieldset>
        {preview && (
          <div className="form-summary" aria-live="polite">
            <strong>{t('diary.preview')}</strong>
            <NutrientValues nutrients={preview} />
          </div>
        )}
        {error !== undefined && (
          <p className="form-error" role="alert">
            {errorText(error, 'errors.saveEntry')}
          </p>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="action action-secondary"
            disabled={saving}
            onClick={onCancel}
          >
            {t('common.cancel')}
          </button>
          <button type="submit" className="action" disabled={saving}>
            {t(saving ? 'common.saving' : 'diary.saveEntry')}
          </button>
        </div>
      </form>
    </Card>
  )
}
