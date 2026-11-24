import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useLocale } from '../../i18n/useLocale'
import { dateFromKey, keyFromDayNumber } from '../../utils/local-date'

type Point = { date: number; value: number | null; target?: number | null }

function weightTicks(points: Point[]) {
  let minimum = Infinity
  let maximum = -Infinity
  for (const { value } of points) {
    if (value === null) continue
    minimum = Math.min(minimum, value)
    maximum = Math.max(maximum, value)
  }
  if (!Number.isFinite(minimum)) return undefined
  const step = Math.max(0.5, Math.ceil((maximum - minimum) / 2) / 2)
  const bottom = Math.max(0, Math.floor(minimum / step) * step - step)
  const top = Math.ceil(maximum / step) * step + step
  return Array.from(
    { length: (top - bottom) / step + 1 },
    (_, index) => bottom + index * step,
  )
}

export function TrendChart({
  points,
  title,
  unit,
  valueLabel,
  targetLabel,
  domain,
  connectMeasurements = false,
}: {
  points: Point[]
  title: string
  unit: string
  valueLabel: string
  targetLabel?: string
  domain: [number, number]
  connectMeasurements?: boolean
}) {
  const { t, number, shortDay, calendarDate } = useLocale()
  const [start, end] = domain
  const axisRange: [number, number] =
    start === end ? [start - 1, end + 1] : domain
  const ticks = Array.from(
    new Set(
      Array.from({ length: 4 }, (_, index) =>
        Math.round(start + ((end - start) * index) / 3),
      ),
    ),
  )
  const showYear = end - start > 300
  const yTicks = connectMeasurements ? weightTicks(points) : undefined

  return (
    <div className="trend-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={points}
          aria-label={title}
          margin={{ top: 12, right: 14, bottom: 4, left: 0 }}
        >
          <CartesianGrid
            stroke="var(--color-line)"
            vertical={false}
            strokeDasharray="3 5"
          />
          <XAxis
            type="number"
            dataKey="date"
            domain={axisRange}
            ticks={ticks}
            tickFormatter={(value: number) => {
              const date = dateFromKey(keyFromDayNumber(value))
              return showYear ? calendarDate(date) : shortDay(date)
            }}
            tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            minTickGap={16}
          />
          <YAxis
            width={48}
            domain={
              yTicks
                ? [yTicks[0] ?? 'auto', yTicks.at(-1) ?? 'auto']
                : [0, 'auto']
            }
            ticks={yTicks}
            tickFormatter={number}
            tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            filterNull={false}
            labelFormatter={(value) =>
              Number.isFinite(Number(value))
                ? calendarDate(dateFromKey(keyFromDayNumber(Number(value))))
                : ''
            }
            formatter={(value) =>
              value == null
                ? t('progress.noLogDay')
                : `${number(Number(value))} ${unit}`
            }
            contentStyle={{
              background: 'var(--color-surface)',
              border: '1px solid var(--color-line)',
              borderRadius: 12,
            }}
            cursor={{ stroke: 'var(--color-muted)', strokeDasharray: '3 5' }}
          />
          {targetLabel && (
            <Line
              dataKey="target"
              name={targetLabel}
              stroke="var(--color-muted)"
              strokeDasharray="5 5"
              dot={false}
              isAnimationActive={false}
            />
          )}
          <Line
            type="linear"
            dataKey="value"
            name={valueLabel}
            stroke="var(--color-accent)"
            strokeWidth={2.5}
            dot={{
              r: points.length > 15 ? 2 : 3,
              fill: 'var(--color-accent)',
              strokeWidth: 0,
            }}
            activeDot={{ r: 5, stroke: 'var(--color-canvas)', strokeWidth: 2 }}
            connectNulls={connectMeasurements}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
