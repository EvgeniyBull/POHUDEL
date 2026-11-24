import { useCallback } from 'react'
import { useState } from 'react'
import { Scale } from 'lucide-react'
import { StorageError } from '../../components/shared/StorageError'
import { Card } from '../../components/ui/Card'
import { Skeleton } from '../../components/ui/Skeleton'
import { useStoredData } from '../../hooks/useStoredData'
import { useLocale } from '../../i18n/useLocale'
import {
  goalTrend,
  summarizeWeights,
  weightsForPeriod,
} from '../../services/nutrition/analytics'
import type { WeightPeriod } from '../../services/nutrition/analytics'
import { useNutritionRepository } from '../../app/nutrition-context'
import type { NutritionGoal, WeightRecord } from '../../types/nutrition'
import { dateFromKey, dayNumber, shiftDay } from '../../utils/local-date'
import { TrendChart } from './TrendChart'
import { WeightForm } from './WeightForm'

const periods = [7, 30, 90, 'all'] as const

export function WeightProgress({
  today,
  goal,
}: {
  today: string
  goal?: NutritionGoal
}) {
  const { t, number, signed, calendarDate } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const loadWeights = useCallback(
    () => nutritionRepository.listWeights(),
    [nutritionRepository],
  )
  const { result, retry } = useStoredData(loadWeights)
  const [period, setPeriod] = useState<WeightPeriod>(30)
  const [form, setForm] = useState<{ initial?: WeightRecord }>()
  const [confirmDay, setConfirmDay] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const [status, setStatus] = useState('')
  const records = result.kind === 'ready' ? result.value : []
  const measurements = weightsForPeriod(records, today, period)
  const points = measurements.map(({ day, weightKg }) => ({
    date: dayNumber(day),
    value: weightKg,
  }))
  const firstDay =
    period === 'all'
      ? (measurements[0]?.day ?? today)
      : shiftDay(today, 1 - period)
  const lastDay = period === 'all' ? (measurements.at(-1)?.day ?? today) : today
  const stats = summarizeWeights(records)

  async function remove(day: string) {
    setPending(true)
    setError(false)
    try {
      await nutritionRepository.deleteWeight(day)
      setConfirmDay('')
      setStatus('progress.weightDeleted')
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  function open(initial?: WeightRecord) {
    setStatus('')
    setConfirmDay('')
    setError(false)
    setForm({ initial })
  }

  return (
    <section className="feature-stack" aria-labelledby="weight-history-heading">
      <Card className="analytics-card">
        <header className="card-heading">
          <span className="tile-icon">
            <Scale size={21} aria-hidden="true" />
          </span>
          <h2 id="weight-history-heading">{t('progress.history')}</h2>
          <button
            className="action chart-action"
            type="button"
            onClick={() => open()}
          >
            {t('progress.addWeight')}
          </button>
        </header>
        <div
          className="segmented period-switch"
          role="group"
          aria-label={t('progress.period')}
        >
          {periods.map((option) => (
            <button
              type="button"
              className="action action-secondary"
              key={option}
              aria-pressed={option === period}
              onClick={() => setPeriod(option)}
            >
              {option === 'all'
                ? t('progress.all')
                : t('common.dayCount', { count: option })}
            </button>
          ))}
        </div>
        {result.kind === 'loading' && <Skeleton />}
        {result.kind === 'error' && <StorageError retry={retry} />}
        {result.kind === 'ready' &&
          (points.length ? (
            <TrendChart
              points={points}
              title={t('progress.history')}
              valueLabel={t('progress.weight')}
              unit={t('common.kg')}
              domain={[dayNumber(firstDay), dayNumber(lastDay)]}
              connectMeasurements
            />
          ) : (
            <p className="chart-empty">{t('progress.noWeights')}</p>
          ))}
        <p className="field-hint">{t('progress.weightRule')}</p>
      </Card>
      {status && <p role="status">{t(status)}</p>}
      {form && (
        <WeightForm
          key={form.initial?.day ?? 'new'}
          initial={form.initial}
          today={today}
          onCancel={() => setForm(undefined)}
          onSaved={() => {
            setForm(undefined)
            setStatus('progress.weightSaved')
          }}
        />
      )}
      {stats && (
        <Card className="analytics-card">
          <h3>{t('progress.weightStats')}</h3>
          <dl className="metric-grid">
            {(['start', 'current', 'change', 'low', 'high'] as const).map(
              (key) => (
                <div key={key}>
                  <dt>{t(`progress.${key}`)}</dt>
                  <dd>
                    {key === 'change'
                      ? signed(stats.change)
                      : number(stats[key])}{' '}
                    {t('common.kg')}
                  </dd>
                </div>
              ),
            )}
            <div>
              <dt>{t('progress.measurements')}</dt>
              <dd>{number(stats.count)}</dd>
            </div>
          </dl>
          {goal && stats.count > 1 && (
            <p className="field-hint">
              {t(
                goalTrend(stats, goal) === 'aligned'
                  ? 'progress.trendAligned'
                  : 'progress.trendObserve',
              )}
            </p>
          )}
        </Card>
      )}
      {records.length > 0 && (
        <Card className="analytics-card">
          <h3>{t('progress.measurements')}</h3>
          <ul className="diary-entries weight-records">
            {records.map((record) => (
              <li key={record.day}>
                <div>
                  <strong>
                    {number(record.weightKg)} {t('common.kg')}
                  </strong>
                  <p className="field-hint">
                    <time dateTime={record.day}>
                      {calendarDate(dateFromKey(record.day))}
                    </time>
                  </p>
                  {record.note && <p className="weight-note">{record.note}</p>}
                </div>
                {confirmDay === record.day ? (
                  <div className="entry-actions">
                    <button
                      className="action action-secondary"
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setConfirmDay('')
                        setError(false)
                      }}
                    >
                      {t('common.keep')}
                    </button>
                    <button
                      className="action"
                      type="button"
                      disabled={pending}
                      onClick={() => void remove(record.day)}
                    >
                      {t(pending ? 'common.deleting' : 'common.confirmDelete')}
                    </button>
                  </div>
                ) : (
                  <div className="entry-actions">
                    <button
                      className="action action-secondary"
                      type="button"
                      disabled={pending}
                      aria-label={t('diary.editNamed', {
                        name: calendarDate(dateFromKey(record.day)),
                      })}
                      onClick={() => open(record)}
                    >
                      {t('common.edit')}
                    </button>
                    <button
                      className="action action-secondary"
                      type="button"
                      disabled={pending}
                      aria-label={t('diary.deleteNamed', {
                        name: calendarDate(dateFromKey(record.day)),
                      })}
                      onClick={() => {
                        setError(false)
                        setConfirmDay(record.day)
                      }}
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {error && (
            <p className="form-error" role="alert">
              {t('errors.weightDelete')}
            </p>
          )}
        </Card>
      )}
    </section>
  )
}
