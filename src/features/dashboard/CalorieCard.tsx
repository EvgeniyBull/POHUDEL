import { useLocale } from '../../i18n/useLocale'
import { Flame } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Pie, PieChart, ResponsiveContainer } from 'recharts'
import { Card } from '../../components/ui/Card'
import { Link } from 'react-router'
import { paths } from '../../app/routes'
import {
  calorieBalance,
  progressPercent,
} from '../../services/nutrition/totals'

export function CalorieCard({
  consumed,
  target,
}: {
  consumed: number
  target: number | null
}) {
  const { t, number: formatNumber } = useLocale()
  const balance = target === null ? null : calorieBalance(consumed, target)
  const percent = target === null ? 0 : progressPercent(consumed, target)
  const displayedCalories = formatNumber(
    balance ? balance.overTarget || balance.remaining : consumed,
  )
  const chartData = [
    { value: percent, fill: 'var(--color-accent)' },
    { value: 100 - percent, fill: 'var(--color-line)' },
  ]

  return (
    <Card className="energy-card" aria-labelledby="energy-heading">
      <header className="card-heading">
        <span className="tile-icon">
          <Flame size={21} aria-hidden="true" />
        </span>
        <div>
          <h2 id="energy-heading">{t('dashboard.calorieBalance')}</h2>
          <p>{t('dashboard.energy')}</p>
        </div>
      </header>
      <div className="energy-chart">
        <div className="energy-ring" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart accessibilityLayer={false}>
              <Pie
                data={chartData}
                dataKey="value"
                startAngle={90}
                endAngle={-270}
                innerRadius="87%"
                outerRadius="100%"
                stroke="none"
                isAnimationActive={false}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="energy-center">
          <strong
            style={
              {
                '--calorie-length': Math.max(4, displayedCalories.length),
              } as CSSProperties
            }
          >
            {displayedCalories}
          </strong>
          <span>
            {balance
              ? balance.overTarget
                ? t('dashboard.over')
                : t('dashboard.remaining')
              : t('dashboard.logged')}
          </span>
        </div>
      </div>
      <dl className="energy-totals">
        <div>
          <dt>{t('dashboard.consumed')}</dt>
          <dd>
            {formatNumber(consumed)} <span>{t('common.kcal')}</span>
          </dd>
        </div>
        <div>
          <dt>{t('dashboard.target')}</dt>
          <dd>
            {target === null ? (
              <>
                <span>{t('targetModes.unset')}</span>
                <Link className="text-link target-shortcut" to={paths.targets}>
                  {t('targetModes.configure')}
                </Link>
              </>
            ) : (
              <>
                {formatNumber(target)} <span>{t('common.kcal')}</span>
              </>
            )}
          </dd>
        </div>
      </dl>
    </Card>
  )
}
