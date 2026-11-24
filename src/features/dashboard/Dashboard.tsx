import { useLocale } from '../../i18n/useLocale'
import { CalendarDays, Plus, ScanLine } from 'lucide-react'
import { useCallback } from 'react'
import { paths } from '../../app/routes'
import { useProfileSettings } from '../../app/profile-context'
import { StorageError } from '../../components/shared/StorageError'
import { ActionLink } from '../../components/ui/Action'
import { Card } from '../../components/ui/Card'
import { Skeleton } from '../../components/ui/Skeleton'
import { useLocalDay } from '../../hooks/useLocalDay'
import { useStoredData } from '../../hooks/useStoredData'
import { summarizeDiary } from '../../services/nutrition/food'
import { planNutrients } from '../../services/nutrition/goal-targets'
import { useNutritionRepository } from '../../app/nutrition-context'
import { localDateKey } from '../../utils/local-date'
import { CalorieCard } from './CalorieCard'
import { MacroCard } from './MacroCard'
import { MealOverview } from './MealOverview'

export function Component() {
  const { t, day: formatDay } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const now = useLocalDay()
  const day = localDateKey(now)
  const { plan } = useProfileSettings()
  const target = planNutrients(plan)
  const loadEntries = useCallback(
    () => nutritionRepository.listDiary(day),
    [day, nutritionRepository],
  )
  const { result, retry } = useStoredData(loadEntries)
  const loadPlan = useCallback(
    () => nutritionRepository.planner.listPlan(day, day),
    [day, nutritionRepository],
  )
  const planned = useStoredData(loadPlan).result
  if (result.kind === 'loading') return <Skeleton />
  if (result.kind === 'error') return <StorageError retry={retry} />
  const { meals, consumed } = summarizeDiary(result.value)

  return (
    <>
      <header className="page-heading">
        <div>
          <p className="page-context">
            <CalendarDays size={16} aria-hidden="true" />
            {formatDay(now)}
          </p>
          <h1>{t('dashboard.greeting')}</h1>
        </div>
      </header>
      <div className="nutrition-grid">
        <CalorieCard
          consumed={consumed.calories}
          target={target?.calories ?? null}
        />
        <div
          className="quick-actions"
          role="group"
          aria-label={t('dashboard.quick')}
        >
          <ActionLink to={`${paths.diary}?action=add-food&day=${day}`}>
            <Plus size={21} aria-hidden="true" /> {t('diary.addFood')}
          </ActionLink>
          <ActionLink to={paths.scanner} secondary>
            <ScanLine size={21} aria-hidden="true" /> {t('scanner.title')}
          </ActionLink>
        </div>
        <MacroCard consumed={consumed} target={target} />
        <MealOverview meals={meals} />
      </div>
      {planned.kind === 'ready' && planned.value.length > 0 && (
        <Card className="dashboard-plan">
          <div className="planner-card-heading">
            <div>
              <h2>{t('planning.savedMeals')}</h2>
              <p className="field-hint">
                {t('planning.plannedCount', { count: planned.value.length })}
              </p>
            </div>
            <ActionLink to={paths.planner} secondary>
              {t('planning.openPlan')}
            </ActionLink>
          </div>
        </Card>
      )}
    </>
  )
}
