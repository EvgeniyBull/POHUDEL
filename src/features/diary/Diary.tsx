import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useProfileSettings } from '../../app/profile-context'
import { NutrientValues } from '../../components/shared/NutrientValues'
import { PageHeader } from '../../components/shared/PageHeader'
import { StorageError } from '../../components/shared/StorageError'
import { Card } from '../../components/ui/Card'
import { DatePicker } from '../../components/ui/DatePicker'
import { Skeleton } from '../../components/ui/Skeleton'
import { useLocalDay } from '../../hooks/useLocalDay'
import { useStoredData } from '../../hooks/useStoredData'
import { useLocale } from '../../i18n/useLocale'
import {
  isMealSlot,
  mealSlots,
  summarizeDiary,
} from '../../services/nutrition/food'
import { calorieBalance } from '../../services/nutrition/totals'
import { targetsForDay } from '../../services/nutrition/goal-targets'
import { useNutritionRepository } from '../../app/nutrition-context'
import type { MealSlot } from '../../types/nutrition'
import {
  assertDiaryDay,
  dateFromKey,
  localDateKey,
  resolvedDiaryDay,
  shiftDay,
} from '../../utils/local-date'
import { CopyMeal } from './CopyMeal'
import { DiaryMeal } from './DiaryMeal'
import { FoodEntryForm } from './FoodEntryForm'

type Feedback = { key: string; added?: number; skipped?: number }

function useDiaryEntries(day: string) {
  const repository = useNutritionRepository()
  const load = useCallback(() => repository.listDiary(day), [repository, day])
  return useStoredData(load)
}

export function Component() {
  const { t, number, day: formatDay } = useLocale()
  const settings = useProfileSettings()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState<Feedback>()
  const [dateError, setDateError] = useState(false)
  const today = localDateKey(useLocalDay())
  const day = resolvedDiaryDay(params.get('day'), today)
  const target = targetsForDay(settings, day, today)
  const editId = params.get('edit')
  const action = params.get('action')
  const selectedSlot = params.get('meal') ?? ''
  const initialSlot = isMealSlot(selectedSlot) ? selectedSlot : 'breakfast'
  const { result, retry } = useDiaryEntries(day)
  const entries = result.kind === 'ready' ? result.value : []
  const entry = editId ? entries.find(({ id }) => id === editId) : undefined
  const { consumed } = summarizeDiary(entries)
  const balance = target && calorieBalance(consumed.calories, target.calories)

  function changeView(
    date: string,
    options?: { slot?: MealSlot; editId?: string; copy?: boolean },
  ) {
    setDateError(false)
    const next = new URLSearchParams()
    if (date !== today || options) next.set('day', date)
    if (options?.slot) {
      next.set('action', 'add-food')
      next.set('meal', options.slot)
    }
    if (options?.editId) next.set('edit', options.editId)
    if (options?.copy) next.set('action', 'copy')
    setParams(next, { replace: true, preventScrollReset: true })
  }

  function browse(date: string) {
    setStatus(undefined)
    changeView(date)
  }

  return (
    <>
      <PageHeader
        title={t('diary.title')}
        description={formatDay(dateFromKey(day))}
      />
      <div className="diary-layout">
        <div className="day-actions">
          <button
            type="button"
            className="action action-secondary"
            disabled={day <= '0001-01-01'}
            onClick={() => browse(shiftDay(day, -1))}
          >
            {t('diary.previous')}
          </button>
          <button
            type="button"
            className="action action-secondary"
            disabled={day === today}
            onClick={() => browse(today)}
          >
            {t('common.today')}
          </button>
          <button
            type="button"
            className="action action-secondary"
            disabled={day === today}
            onClick={() => browse(shiftDay(day, 1))}
          >
            {t('diary.next')}
          </button>
        </div>
        <form
          key={day}
          noValidate
          className="diary-date"
          onSubmit={(event) => {
            event.preventDefault()
            const date = String(
              new FormData(event.currentTarget).get('day') ?? '',
            )
            try {
              assertDiaryDay(date, today)
              browse(date)
            } catch {
              setDateError(true)
            }
          }}
        >
          <DatePicker
            label={t('diary.date')}
            name="day"
            defaultValue={day}
            max={today}
          />
          <button type="submit" className="action action-secondary">
            {t('diary.viewDate')}
          </button>
        </form>
        {dateError && (
          <p className="form-error" role="alert">
            {t('errors.day')}
          </p>
        )}
        {status && (
          <p role="status">
            {t(status.key, { added: status.added, skipped: status.skipped })}
          </p>
        )}
        {action === 'copy' ? (
          <CopyMeal
            key={day}
            day={day}
            today={today}
            onCancel={() => changeView(day)}
            onCopied={(destination, counts) => {
              setStatus({ key: 'diary.copied', ...counts })
              changeView(destination)
            }}
          />
        ) : (
          <div>
            <button
              type="button"
              className="action action-secondary"
              onClick={() => {
                setStatus(undefined)
                changeView(day, { copy: true })
              }}
            >
              {t('diary.copy')}
            </button>
          </div>
        )}
        {result.kind === 'loading' && <Skeleton />}
        {result.kind === 'error' && <StorageError retry={retry} />}
        {result.kind === 'ready' && (
          <>
            {(action === 'add-food' || entry) && (
              <FoodEntryForm
                key={`${day}-${editId ?? initialSlot}`}
                day={day}
                entry={entry}
                initialSlot={initialSlot}
                onCancel={() => changeView(day)}
                onSaved={() => {
                  setStatus({ key: 'diary.saved' })
                  changeView(day)
                }}
              />
            )}
            {editId && !entry && (
              <p className="form-error" role="alert">
                {t('errors.entryMissing')}
              </p>
            )}
            <Card className="diary-meal">
              <h2>{t('diary.totals')}</h2>
              <NutrientValues nutrients={consumed} target={target} />
              {balance && target && (
                <>
                  <dl className="diary-totals">
                    <div>
                      <dt>{t('dashboard.target')}</dt>
                      <dd>
                        {number(target.calories)} {t('common.kcal')}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        {t(
                          balance.overTarget
                            ? 'diary.excess'
                            : 'diary.remaining',
                        )}
                      </dt>
                      <dd>
                        {number(balance.overTarget || balance.remaining)}{' '}
                        {t('common.kcal')}
                      </dd>
                    </div>
                  </dl>
                  {day !== today && (
                    <p className="field-hint">{t('diary.currentReference')}</p>
                  )}
                </>
              )}
            </Card>
            {mealSlots.map((slot) => (
              <DiaryMeal
                key={`${day}-${slot}`}
                slot={slot}
                entries={entries.filter((item) => item.slot === slot)}
                onAdd={() => {
                  setStatus(undefined)
                  changeView(day, { slot })
                }}
                onEdit={(id) => {
                  setStatus(undefined)
                  changeView(day, { editId: id })
                }}
                onDeleted={(id) => {
                  setStatus({ key: 'diary.deleted' })
                  if (editId === id) changeView(day)
                }}
              />
            ))}
          </>
        )}
      </div>
    </>
  )
}
