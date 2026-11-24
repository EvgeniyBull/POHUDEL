import { LockKeyhole } from 'lucide-react'
import { NutrientValues } from '../../components/shared/NutrientValues'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'
import { mealSlots } from '../../services/nutrition/food'
import {
  plannedTotals,
  scaledNutrients,
  textFor,
} from '../../services/planner/planning'
import { recipeIngredients } from '../../services/planner/shopping'
import type { MealSlot, Nutrients } from '../../types/nutrition'
import type { PlannedMeal, Recipe } from '../../types/planner'
import { dateFromKey } from '../../utils/local-date'
import type { Assignment } from './PlanForms'

function PlannedRecipe({
  row,
  weekly,
  today,
  pending,
  current,
  onRecipe,
  onAssign,
  onLog,
  onLock,
  onRemove,
}: {
  row: PlannedMeal
  weekly: boolean
  today: string
  pending: boolean
  current?: Recipe
  onRecipe: (id: string) => void
  onAssign: (assignment: Assignment) => void
  onLog: (row: PlannedMeal) => void
  onLock: (row: PlannedMeal) => void
  onRemove: (row: PlannedMeal) => void
}) {
  const { t, language, number } = useLocale()
  const name = textFor(row.recipe.name, language)
  const currentVersion = current?.updatedAt === row.recipe.updatedAt
  const totals = scaledNutrients(row.recipe.perServing, row.servings)
  return (
    <div className="planned-recipe">
      <div className="planner-card-heading">
        {currentVersion ? (
          <button
            type="button"
            className="recipe-title-link"
            onClick={() => onRecipe(row.recipe.id)}
          >
            {name}
          </button>
        ) : (
          <strong>{name}</strong>
        )}
        <span className="recipe-energy">
          {number(totals.calories)} {t('common.kcal')}
        </span>
      </div>
      <div className="recipe-meta">
        <span>{t('planning.planAmount', { value: number(row.servings) })}</span>
        {row.locked && (
          <span>
            <LockKeyhole size={12} aria-hidden="true" />
            {t('planning.locked')}
          </span>
        )}
        {row.logged && <span>{t('planning.logged')}</span>}
      </div>
      {!weekly && (
        <>
          {!currentVersion && (
            <details className="planned-snapshot">
              <summary>{t('planning.details')}</summary>
              <ul className="recipe-ingredients">
                {recipeIngredients(row.recipe, row.servings).map(
                  (ingredient, index) => (
                    <li key={index}>
                      <span>{textFor(ingredient.name, language)}</span>
                      <strong>
                        {number(ingredient.amount)}{' '}
                        {ingredient.unit === 'none'
                          ? ''
                          : t(`planning.unit_${ingredient.unit}`)}
                      </strong>
                    </li>
                  ),
                )}
              </ul>
              <ol className="recipe-steps">
                {row.recipe.steps.map((step, index) => (
                  <li key={index}>{textFor(step, language)}</li>
                ))}
              </ol>
            </details>
          )}
          <div className="entry-actions">
            {row.day <= today && !row.logged && (
              <button
                type="button"
                className="action"
                onClick={() => onLog(row)}
              >
                {t('planning.logMeal')}
              </button>
            )}
            <button
              type="button"
              className="action action-secondary"
              onClick={() =>
                onAssign({ day: row.day, slot: row.slot, meal: row })
              }
            >
              {t('planning.replace')}
            </button>
            <button
              type="button"
              className="action action-secondary"
              disabled={pending}
              aria-pressed={row.locked}
              onClick={() => onLock(row)}
            >
              {t(row.locked ? 'planning.unlock' : 'planning.lock')}
            </button>
            <button
              type="button"
              className="action action-secondary"
              disabled={pending}
              aria-label={t('planning.deleteNamed', { name })}
              onClick={() => onRemove(row)}
            >
              {t('common.delete')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function PlanDayCard({
  date,
  today,
  weekly,
  pending,
  target,
  entries,
  recipes,
  onOpen,
  onRecipe,
  onAssign,
  onLog,
  onRegenerate,
  onLock,
  onRemove,
}: {
  date: string
  today: string
  weekly: boolean
  pending: boolean
  target: Nutrients | null
  entries: PlannedMeal[]
  recipes: Recipe[]
  onOpen: () => void
  onRecipe: (id: string) => void
  onAssign: (assignment: Assignment) => void
  onLog: (row: PlannedMeal) => void
  onRegenerate: (slot: MealSlot) => void
  onLock: (row: PlannedMeal) => void
  onRemove: (row: PlannedMeal) => void
}) {
  const { t, day: formatDay } = useLocale()
  return (
    <Card className="planner-day">
      <div className="planner-card-heading">
        <h3>{formatDay(dateFromKey(date))}</h3>
        {weekly && (
          <button type="button" className="text-link" onClick={onOpen}>
            {t('planning.openDay')}
          </button>
        )}
      </div>
      <section className="planned-nutrition">
        <h4>{t('planning.planned')}</h4>
        <NutrientValues nutrients={plannedTotals(entries)} target={target} />
      </section>
      {mealSlots.map((slot) => {
        const rows = entries.filter((row) => row.slot === slot)
        return (
          <section key={slot} className="planner-slot">
            <header className="planner-card-heading">
              <h4>{t(`meals.${slot}`)}</h4>
              {!weekly && (
                <div className="slot-actions">
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => onAssign({ day: date, slot })}
                  >
                    {t('planning.addRecipe')}
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    disabled={
                      !target ||
                      pending ||
                      rows.some((row) => row.locked || row.logged)
                    }
                    onClick={() => onRegenerate(slot)}
                  >
                    {t('planning.replaceSlot')}
                  </button>
                </div>
              )}
            </header>
            {!rows.length && (
              <p className="field-hint">{t('planning.emptySlot')}</p>
            )}
            {rows.map((row) => (
              <PlannedRecipe
                key={row.id}
                row={row}
                weekly={weekly}
                today={today}
                pending={pending}
                current={recipes.find((recipe) => recipe.id === row.recipe.id)}
                onRecipe={onRecipe}
                onAssign={onAssign}
                onLog={onLog}
                onLock={onLock}
                onRemove={onRemove}
              />
            ))}
          </section>
        )
      })}
      {!weekly && date > today && entries.length > 0 && (
        <p className="field-hint">{t('planning.futureLog')}</p>
      )}
    </Card>
  )
}
