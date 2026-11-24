import { useNutritionRepository } from '../../app/nutrition-context'
import { useState } from 'react'
import { ShoppingBasket, Trash2 } from 'lucide-react'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import {
  assertIngredient,
  planDays,
  textFor,
  weekStart,
} from '../../services/planner/planning'
import { recipeIngredients } from '../../services/planner/shopping'
import type { PlannedMeal, ShoppingItem } from '../../types/planner'
import { parseDecimal } from '../../utils/decimal'
import { DomainError } from '../../utils/DomainError'
import { dateFromKey, shiftDay } from '../../utils/local-date'
import { ActionError, UnitSelect } from './PlannerControls'
import { field, ingredientUnit, usePlannerAction } from './planner-ui'

type Scope = 'day' | 'week' | 'days' | 'meals'
const scopes: Scope[] = ['day', 'week', 'days', 'meals']

export function ShoppingList({
  day,
  meals,
  items,
}: {
  day: string
  meals: PlannedMeal[]
  items: ShoppingItem[]
}) {
  const { t, number, day: formatDay, shortDay, language } = useLocale()
  const { planner } = useNutritionRepository()
  const { run, pending, message } = usePlannerAction()
  const [scope, setScope] = useState<Scope>('day')
  const [selected, setSelected] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [status, setStatus] = useState('')
  const first = weekStart(day)
  const days = planDays(first, shiftDay(first, 6))
  const chosen = meals.filter(
    (entry) =>
      scope === 'week' ||
      (scope === 'day' && entry.day === day) ||
      (scope === 'days' && selected.includes(entry.day)) ||
      (scope === 'meals' && selected.includes(entry.id)),
  )
  const sorted = [...items].sort(
    (a, b) =>
      Number(a.checked) - Number(b.checked) ||
      textFor(a.name, language).localeCompare(
        textFor(b.name, language),
        language,
      ),
  )

  function toggle(key: string) {
    setSelected((values) =>
      values.includes(key)
        ? values.filter((value) => value !== key)
        : [...values, key],
    )
  }

  return (
    <div className="shopping-layout">
      <Card className="planner-toolbar">
        <h2>{t('planning.shoppingSelection')}</h2>
        <p className="field-hint">{formatDay(dateFromKey(day))}</p>
        <Select
          label={t('planning.shoppingSource')}
          value={scope}
          onChange={(value) => {
            const next = scopes.find((entry) => entry === value)
            if (next) {
              setScope(next)
              setSelected([])
              setStatus('')
            }
          }}
          options={[
            { value: 'day', label: t('planning.shoppingDay') },
            { value: 'week', label: t('planning.shoppingWeek') },
            { value: 'days', label: t('planning.shoppingDays') },
            { value: 'meals', label: t('planning.shoppingMeals') },
          ]}
        />
        {scope === 'days' && (
          <div className="check-grid">
            {days.map((date) => (
              <label className="check-tile" key={date}>
                <input
                  type="checkbox"
                  checked={selected.includes(date)}
                  onChange={() => toggle(date)}
                />
                <span>{formatDay(dateFromKey(date))}</span>
              </label>
            ))}
          </div>
        )}
        {scope === 'meals' && (
          <div className="check-grid">
            {meals.map((entry) => (
              <label className="check-tile" key={entry.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(entry.id)}
                  onChange={() => toggle(entry.id)}
                />
                <span>
                  {shortDay(dateFromKey(entry.day))} ·{' '}
                  {t(`meals.${entry.slot}`)} ·{' '}
                  {textFor(entry.recipe.name, language)}
                </span>
              </label>
            ))}
          </div>
        )}
        <p className="field-hint">
          {t(
            meals.length ? 'planning.shoppingMerge' : 'planning.shoppingNoPlan',
          )}
        </p>
        <div className="recipe-actions">
          <button
            type="button"
            className="action"
            disabled={pending || !chosen.length}
            onClick={() =>
              void run(
                async () => {
                  if (!chosen.length)
                    throw new DomainError(
                      'planning.noMealsSelected',
                      'Select planned meals.',
                    )
                  await planner.addShopping(
                    chosen.flatMap((meal) =>
                      recipeIngredients(meal.recipe, meal.servings),
                    ),
                  )
                },
                () => setStatus('planning.shoppingAdded'),
              )
            }
          >
            {t('planning.shoppingRecipe')}
          </button>
          {chosen.length > 0 && (
            <span className="page-context">
              {t('common.recordCount', { count: chosen.length })}
            </span>
          )}
        </div>
      </Card>
      <Card className="planner-toolbar">
        <div className="planner-card-heading">
          <h2>
            <ShoppingBasket size={21} aria-hidden="true" />
            {t('planning.shopping')}
          </h2>
          <button
            className="action action-secondary"
            type="button"
            onClick={() => {
              setAdding(!adding)
              setConfirm(false)
            }}
          >
            {t('planning.addItem')}
          </button>
        </div>
        {status && <p role="status">{t(status)}</p>}
        <ActionError message={message} />
        {adding && (
          <form
            className="data-form form-summary"
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              const data = new FormData(event.currentTarget)
              void run(
                async () => {
                  const item = {
                    name: { [language]: field(data, 'name') },
                    amount: parseDecimal(field(data, 'amount')),
                    unit: ingredientUnit(field(data, 'unit')),
                  }
                  assertIngredient(item)
                  await planner.addShopping([item])
                },
                () => {
                  setAdding(false)
                  setStatus('planning.shoppingAdded')
                },
              )
            }}
          >
            <label className="form-field">
              <span>{t('planning.ingredient')}</span>
              <input name="name" maxLength={120} required />
            </label>
            <div className="form-columns">
              <label className="form-field">
                <span>{t('planning.amount')}</span>
                <input name="amount" inputMode="decimal" required />
              </label>
              <UnitSelect name="unit" />
            </div>
            <div className="form-actions">
              <button
                className="action action-secondary"
                type="button"
                onClick={() => setAdding(false)}
              >
                {t('common.cancel')}
              </button>
              <button className="action" type="submit" disabled={pending}>
                {t(pending ? 'common.saving' : 'common.save')}
              </button>
            </div>
          </form>
        )}
        {!sorted.length && (
          <p className="field-hint">{t('planning.shoppingEmpty')}</p>
        )}
        <ul className="shopping-items">
          {sorted.map((item) => {
            const name = textFor(item.name, language)
            return (
              <li key={item.id} data-checked={item.checked}>
                <label className="shopping-check">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    disabled={pending}
                    aria-label={t(
                      item.checked
                        ? 'planning.shoppingUncheck'
                        : 'planning.shoppingCheck',
                      { name },
                    )}
                    onChange={(event) => {
                      const checked = event.target.checked
                      void run(() => planner.checkShopping(item.id, checked))
                    }}
                  />
                  <span>{name}</span>
                  <strong>
                    {number(item.amount)}{' '}
                    {item.unit === 'none'
                      ? ''
                      : t(`planning.unit_${item.unit}`)}
                  </strong>
                </label>
                <button
                  className="icon-button"
                  type="button"
                  disabled={pending}
                  aria-label={t('planning.deleteNamed', { name })}
                  onClick={() =>
                    void run(() => planner.removeShopping(item.id))
                  }
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
        {sorted.length > 0 && (
          <div className="recipe-actions">
            <button
              className="action action-secondary"
              type="button"
              disabled={pending || !sorted.some(({ checked }) => checked)}
              onClick={() =>
                void run(
                  () => planner.clearShopping(true),
                  () => setStatus('planning.cleared'),
                )
              }
            >
              {t('planning.clearChecked')}
            </button>
            <button
              className="action action-secondary"
              type="button"
              disabled={pending}
              onClick={() => setConfirm(true)}
            >
              {t('planning.clearList')}
            </button>
          </div>
        )}
        {confirm && (
          <div className="form-summary">
            <p>{t('planning.clearListConfirm')}</p>
            <div className="form-actions">
              <button
                className="action action-secondary"
                type="button"
                disabled={pending}
                onClick={() => setConfirm(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                className="action"
                type="button"
                disabled={pending}
                onClick={() =>
                  void run(
                    () => planner.clearShopping(false),
                    () => {
                      setConfirm(false)
                      setStatus('planning.cleared')
                    },
                  )
                }
              >
                {t('planning.clearConfirm')}
              </button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
