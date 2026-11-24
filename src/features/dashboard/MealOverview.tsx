import { useLocale } from '../../i18n/useLocale'
import { Coffee, Moon, Sandwich, Sun, Utensils } from 'lucide-react'
import { Link } from 'react-router'
import { paths } from '../../app/routes'
import { Card } from '../../components/ui/Card'
import { mealSlots } from '../../services/nutrition/food'
import type { Meal } from '../../types/nutrition'

const mealIcons = {
  breakfast: Coffee,
  lunch: Sun,
  dinner: Moon,
  snacks: Sandwich,
}

export function MealOverview({ meals }: { meals: readonly Meal[] }) {
  const { t, foodName, number: formatNumber } = useLocale()
  return (
    <Card className="meal-card" aria-labelledby="meal-heading">
      <header className="card-heading">
        <span className="tile-icon">
          <Utensils size={21} aria-hidden="true" />
        </span>
        <div>
          <h2 id="meal-heading">{t('dashboard.meals')}</h2>
          <p>{t('dashboard.todayDiary')}</p>
        </div>
        <Link to={paths.diary} className="text-link">
          {t('dashboard.viewDiary')}
        </Link>
      </header>
      <ul className="meal-list">
        {mealSlots.map((slot) => {
          const Icon = mealIcons[slot]
          const meal = meals.find((entry) => entry.slot === slot)
          return (
            <li key={slot}>
              <span className="meal-icon">
                <Icon size={19} aria-hidden="true" />
              </span>
              <div className="meal-text">
                <strong>{t(`meals.${slot}`)}</strong>
                <p>
                  {meal
                    ? meal.foods.map(foodName).join(', ')
                    : t('diary.noFood')}
                </p>
              </div>
              {meal && (
                <span className="meal-calories">
                  <strong>{formatNumber(meal.nutrients.calories)}</strong>{' '}
                  {t('common.kcal')}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
