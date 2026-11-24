import { useNutritionRepository } from '../../app/nutrition-context'
import { useCallback } from 'react'
import { CalendarRange, CookingPot, ShoppingBasket } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useProfileSettings } from '../../app/profile-context'
import { PageHeader } from '../../components/shared/PageHeader'
import { StorageError } from '../../components/shared/StorageError'
import { Skeleton } from '../../components/ui/Skeleton'
import { useLocalDay } from '../../hooks/useLocalDay'
import { useStoredData } from '../../hooks/useStoredData'
import { useLocale } from '../../i18n/useLocale'
import { assertPlanDay, weekStart } from '../../services/planner/planning'
import { planNutrients } from '../../services/nutrition/goal-targets'
import { localDateKey, shiftDay } from '../../utils/local-date'
import { PlanView } from './PlanView'
import { Recipes } from './Recipes'
import { ShoppingList } from './ShoppingList'

const sections = [
  { value: 'plan', icon: CalendarRange },
  { value: 'recipes', icon: CookingPot },
  { value: 'shopping', icon: ShoppingBasket },
] as const
type Section = (typeof sections)[number]['value']

function selectedDay(value: string | null, today: string) {
  if (!value || value > '9999-12-24') return today
  try {
    assertPlanDay(value)
    return value
  } catch {
    return today
  }
}

export function Component() {
  const { t } = useLocale()
  const { planner } = useNutritionRepository()
  const [params, setParams] = useSearchParams()
  const { plan } = useProfileSettings()
  const today = localDateKey(useLocalDay())
  const day = selectedDay(params.get('day'), today)
  const mode = params.get('view') === 'week' ? 'week' : 'day'
  const section =
    sections.find(({ value }) => params.get('tab') === value)?.value ?? 'plan'
  const loadPlan = useCallback(() => {
    const first = weekStart(day)
    return planner.listPlan(first, shiftDay(first, 6))
  }, [day, planner])
  const recipes = useStoredData(
    useCallback(() => planner.listRecipes(), [planner]),
  )
  const meals = useStoredData(loadPlan)
  const preferences = useStoredData(
    useCallback(() => planner.getPreferences(), [planner]),
  )
  const shopping = useStoredData(
    useCallback(() => planner.listShopping(), [planner]),
  )

  function change(tab: Section, date = day, view = mode, recipe?: string) {
    const next = new URLSearchParams()
    if (tab !== 'plan') next.set('tab', tab)
    if (date !== today) next.set('day', date)
    if (view === 'week') next.set('view', view)
    if (recipe) next.set('recipe', recipe)
    setParams(next, { preventScrollReset: true })
  }

  const needed =
    section === 'recipes'
      ? [recipes]
      : section === 'shopping'
        ? [shopping, meals]
        : [recipes, meals, preferences]
  const failure = needed.find((query) => query.result.kind === 'error')
  const loading = needed.some((query) => query.result.kind === 'loading')

  return (
    <>
      <PageHeader
        title={t('navigation.mealPlanner')}
        description={t('planner.context')}
      />
      <nav
        className="planner-nav segmented"
        aria-label={t('navigation.mealPlanner')}
      >
        {sections.map(({ value, icon: Icon }) => (
          <button
            className="action action-secondary"
            type="button"
            key={value}
            aria-pressed={section === value}
            onClick={() => change(value)}
          >
            <Icon size={18} aria-hidden="true" />
            {t(`planning.${value}`)}
          </button>
        ))}
      </nav>
      {failure ? (
        <StorageError retry={failure.retry} />
      ) : loading ? (
        <Skeleton />
      ) : (
        <>
          {section === 'plan' &&
            recipes.result.kind === 'ready' &&
            meals.result.kind === 'ready' &&
            preferences.result.kind === 'ready' && (
              <PlanView
                day={day}
                today={today}
                mode={mode}
                meals={meals.result.value}
                recipes={recipes.result.value}
                preferences={preferences.result.value}
                target={planNutrients(plan)}
                onDay={(date, view) => change('plan', date, view)}
                onMode={(view) => change('plan', day, view)}
                onRecipe={(id) => change('recipes', day, mode, id)}
              />
            )}
          {section === 'recipes' && recipes.result.kind === 'ready' && (
            <Recipes
              recipes={recipes.result.value}
              selected={params.get('recipe')}
              day={day}
              today={today}
              onSelect={(id) => change('recipes', day, mode, id)}
            />
          )}
          {section === 'shopping' &&
            meals.result.kind === 'ready' &&
            shopping.result.kind === 'ready' && (
              <ShoppingList
                key={day}
                day={day}
                meals={meals.result.value}
                items={shopping.result.value}
              />
            )}
        </>
      )}
    </>
  )
}
