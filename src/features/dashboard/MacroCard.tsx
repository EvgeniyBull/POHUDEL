import { useLocale } from '../../i18n/useLocale'
import { Beef, Droplet, Gauge, Wheat } from 'lucide-react'
import { Card } from '../../components/ui/Card'
import { progressPercent } from '../../services/nutrition/totals'
import type { Nutrients } from '../../types/nutrition'

const macros = [
  { key: 'proteinGrams', label: 'dashboard.protein', icon: Beef },
  { key: 'carbohydrateGrams', label: 'dashboard.carbs', icon: Wheat },
  { key: 'fatGrams', label: 'dashboard.fat', icon: Droplet },
] as const

export function MacroCard({
  consumed,
  target,
}: {
  consumed: Nutrients
  target: Nutrients | null
}) {
  const { t, number: formatNumber } = useLocale()
  return (
    <Card className="macro-card" aria-labelledby="macro-heading">
      <header className="card-heading">
        <span className="tile-icon">
          <Gauge size={21} aria-hidden="true" />
        </span>
        <div>
          <h2 id="macro-heading">{t('dashboard.macros')}</h2>
          <p>
            {t(target ? 'dashboard.macroProgress' : 'dashboard.gramsLogged')}
          </p>
        </div>
      </header>
      <ul className="macro-list">
        {macros.map(({ key, label, icon: Icon }) => (
          <li key={key}>
            <div className="macro-label">
              <span>
                <Icon size={18} aria-hidden="true" />
                {t(label)}
              </span>
              <span className="macro-value">
                <strong>{formatNumber(consumed[key])}</strong>
                {target ? ` / ${formatNumber(target[key])}` : ''}{' '}
                {t('common.g')}
              </span>
            </div>
            {target && target[key] > 0 && (
              <progress
                aria-label={t(label)}
                max={100}
                value={progressPercent(consumed[key], target[key])}
              />
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
