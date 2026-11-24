import { useCallback, useState } from 'react'
import { Flame, Gauge } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  NutrientValues,
  nutrientKeys,
  nutrientLabels,
} from '../../components/shared/NutrientValues'
import { StorageError } from '../../components/shared/StorageError'
import { Card } from '../../components/ui/Card'
import { Skeleton } from '../../components/ui/Skeleton'
import { useStoredData } from '../../hooks/useStoredData'
import { useLocale } from '../../i18n/useLocale'
import { summarizeNutritionRange } from '../../services/nutrition/analytics'
import { useNutritionRepository } from '../../app/nutrition-context'
import { targetsForDay } from '../../services/nutrition/goal-targets'
import type { Nutrients, ProfileSettings } from '../../types/nutrition'
import { dayNumber, shiftDay } from '../../utils/local-date'
import { TrendChart } from './TrendChart'

function MacroComparison({
  average,
  target,
}: {
  average: Nutrients
  target: Nutrients | null
}) {
  const { t, number } = useLocale()
  const unit = t('common.g')
  const data = nutrientKeys
    .filter((key) => key !== 'calories')
    .map((key) => ({
      name: t(nutrientLabels[key]),
      average: average[key],
      target: target?.[key] ?? null,
    }))
  return (
    <>
      <div className="chart-legend">
        <span>
          <i />
          {t('progress.average')}
        </span>
        {target && (
          <span>
            <i className="reference" />
            {t('targetModes.average')}
          </span>
        )}
      </div>
      <div className="trend-chart macro-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            aria-label={t('progress.macroHistory')}
            margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--color-line)"
              strokeDasharray="3 5"
            />
            <XAxis
              dataKey="name"
              tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              interval={0}
            />
            <YAxis
              width={42}
              tickFormatter={number}
              tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              formatter={(value) => `${number(Number(value))} ${unit}`}
              cursor={{ fill: 'var(--color-line)', opacity: 0.45 }}
              contentStyle={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-line)',
                borderRadius: 12,
              }}
            />
            <Bar
              dataKey="average"
              name={t('progress.average')}
              fill="var(--color-accent)"
              radius={[5, 5, 0, 0]}
              maxBarSize={38}
              isAnimationActive={false}
            />
            {target && (
              <Bar
                dataKey="target"
                name={t('targetModes.average')}
                fill="var(--color-muted)"
                radius={[5, 5, 0, 0]}
                maxBarSize={38}
                isAnimationActive={false}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  )
}

export function NutritionProgress({
  today,
  settings,
}: {
  today: string
  settings: ProfileSettings
}) {
  const { t, number } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const [period, setPeriod] = useState<7 | 30>(7)
  const firstDay = shiftDay(today, -29)
  const loadDiary = useCallback(
    () => nutritionRepository.listDiaryRange(firstDay, today),
    [firstDay, today, nutritionRepository],
  )
  const { result, retry } = useStoredData(loadDiary)
  if (result.kind === 'loading') return <Skeleton />
  if (result.kind === 'error') return <StorageError retry={retry} />

  const view = summarizeNutritionRange(result.value, today, period)
  const week =
    period === 7 ? view : summarizeNutritionRange(result.value, today, 7)
  const start = shiftDay(today, 1 - period)
  const points = view.daily.map(({ day, consumed }) => ({
    date: dayNumber(day),
    value: consumed?.calories ?? null,
    target: targetsForDay(settings, day, today)?.calories ?? null,
  }))
  const hasTarget = points.some((point) => point.target !== null)
  const loggedTargets = view.daily
    .filter(({ consumed }) => consumed !== null)
    .map(({ day }) => targetsForDay(settings, day, today))
  const macroTarget =
    loggedTargets.length && loggedTargets.every((value) => value !== null)
      ? loggedTargets.reduce<Nutrients>(
          (average, target) => {
            for (const key of nutrientKeys)
              average[key] += (target?.[key] ?? 0) / loggedTargets.length
            return average
          },
          { calories: 0, proteinGrams: 0, fatGrams: 0, carbohydrateGrams: 0 },
        )
      : null

  return (
    <section
      className="feature-stack"
      aria-labelledby="nutrition-history-heading"
    >
      <h2 className="progress-section-title" id="nutrition-history-heading">
        {t('progress.nutrition')}
      </h2>
      <Card className="analytics-card">
        <header className="card-heading">
          <span className="tile-icon">
            <Flame size={21} aria-hidden="true" />
          </span>
          <h3>{t('progress.calorieHistory')}</h3>
        </header>
        <div
          className="segmented period-switch"
          role="group"
          aria-label={t('progress.period')}
        >
          {([7, 30] as const).map((days) => (
            <button
              type="button"
              className="action action-secondary"
              key={days}
              aria-pressed={period === days}
              onClick={() => setPeriod(days)}
            >
              {t('common.dayCount', { count: days })}
            </button>
          ))}
        </div>
        {view.daysLogged ? (
          <>
            <div className="chart-legend">
              <span>
                <i />
                {t('dashboard.consumed')}
              </span>
              {hasTarget && (
                <span>
                  <i className="reference" />
                  {t('targetModes.historical')}
                </span>
              )}
            </div>
            <TrendChart
              title={t('progress.calorieHistory')}
              points={points}
              unit={t('common.kcal')}
              valueLabel={t('dashboard.consumed')}
              targetLabel={hasTarget ? t('targetModes.historical') : undefined}
              domain={[dayNumber(start), dayNumber(today)]}
            />
          </>
        ) : (
          <p className="chart-empty">{t('progress.noLogs')}</p>
        )}
        <p className="field-hint">
          {t(hasTarget ? 'targetModes.chartScope' : 'progress.chartNoTarget')}
        </p>
      </Card>
      <div className="analytics-grid">
        <Card className="analytics-card">
          <header className="card-heading">
            <span className="tile-icon">
              <Gauge size={21} aria-hidden="true" />
            </span>
            <h3>{t('progress.macroHistory')}</h3>
          </header>
          {view.average ? (
            <MacroComparison average={view.average} target={macroTarget} />
          ) : (
            <p className="chart-empty">{t('progress.noLogs')}</p>
          )}
          <p className="field-hint">
            {t('progress.loggedDays')}: {number(view.daysLogged)} /{' '}
            {number(period)}
          </p>
        </Card>
        <Card className="analytics-card">
          <h3>{t('progress.weekly')}</h3>
          {week.average ? (
            <NutrientValues nutrients={week.average} />
          ) : (
            <p className="chart-empty">{t('progress.noLogs')}</p>
          )}
          <p className="field-hint">
            {t('progress.averageScope', {
              days: t('common.dayCount', { count: week.daysLogged }),
            })}
          </p>
        </Card>
      </div>
    </section>
  )
}
