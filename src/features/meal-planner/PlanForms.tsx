import { useNutritionRepository } from '../../app/nutrition-context'
import { Card } from '../../components/ui/Card'
import { DatePicker } from '../../components/ui/DatePicker'
import { Select } from '../../components/ui/Select'
import { NutrientValues } from '../../components/shared/NutrientValues'
import { useLocale } from '../../i18n/useLocale'
import { isMealSlot } from '../../services/nutrition/food'
import {
  assertPlanDay,
  scaledNutrients,
  textFor,
} from '../../services/planner/planning'
import { difficulties } from '../../types/planner'
import type {
  PlannedMeal,
  PlannerPreferences,
  Recipe,
} from '../../types/planner'
import type { MealSlot } from '../../types/nutrition'
import { parseDecimal } from '../../utils/decimal'
import { shiftDay } from '../../utils/local-date'
import {
  ActionError,
  MealCheckboxes,
  PlannerFormHeading,
} from './PlannerControls'
import { field, terms, usePlannerAction } from './planner-ui'
import { useState } from 'react'

export interface Assignment {
  day: string
  slot: MealSlot
  meal?: PlannedMeal
}

export function PlanMealForm({
  assignment,
  recipes,
  onClose,
  onSaved,
}: {
  assignment: Assignment
  recipes: Recipe[]
  onClose: () => void
  onSaved: () => void
}) {
  const { t, language, number } = useLocale()
  const { planner } = useNutritionRepository()
  const { run, pending, message } = usePlannerAction('planner.meal')
  const { meal, day, slot } = assignment
  const [recipeId, setRecipeId] = useState(meal?.recipe.id ?? '')
  const recipe = recipes.find(({ id }) => id === recipeId)
  const [servings, setServings] = useState(String(meal?.servings ?? 1))
  const portions = parseDecimal(servings)
  const choices = [...recipes].sort(
    (a, b) =>
      Number(b.slots.includes(slot)) - Number(a.slots.includes(slot)) ||
      textFor(a.name, language).localeCompare(
        textFor(b.name, language),
        language,
      ),
  )
  return (
    <Card className="form-card">
      <PlannerFormHeading
        title={`${t(meal ? 'planning.replace' : 'planning.addRecipe')} · ${t(`meals.${slot}`)}`}
      />
      <form
        noValidate
        className="data-form"
        onSubmit={(event) => {
          event.preventDefault()
          void run(
            () =>
              planner.savePlannedMeal(
                { day, slot, recipeId, servings: portions },
                meal?.id,
              ),
            onSaved,
          )
        }}
      >
        <fieldset className="data-form form-body" disabled={pending}>
          <Select
            label={t('planning.recipe')}
            value={recipeId}
            onChange={setRecipeId}
            required
            options={choices.map((entry) => ({
              value: entry.id,
              label: `${textFor(entry.name, language)} · ${number(entry.perServing.calories)} ${t('common.kcal')}`,
            }))}
          />
          <label className="form-field">
            <span>{t('planning.planPortion')}</span>
            <input
              inputMode="decimal"
              value={servings}
              onChange={(event) => setServings(event.target.value)}
              required
            />
          </label>
        </fieldset>
        {recipe && portions > 0 && (
          <NutrientValues
            nutrients={scaledNutrients(recipe.perServing, portions)}
          />
        )}
        <ActionError message={message} />
        <div className="form-actions">
          <button
            className="action action-secondary"
            type="button"
            disabled={pending}
            onClick={onClose}
          >
            {t('common.cancel')}
          </button>
          <button
            className="action"
            type="submit"
            disabled={pending || !recipe}
          >
            {t(pending ? 'common.saving' : 'common.save')}
          </button>
        </div>
      </form>
    </Card>
  )
}

export function PlannedLogForm({
  meals,
  onClose,
  onSaved,
}: {
  meals: PlannedMeal[]
  onClose: () => void
  onSaved: (result: { added: number; skipped: number }) => void
}) {
  const { t, language, number } = useLocale()
  const { planner } = useNutritionRepository()
  const { run, pending, message } = usePlannerAction()
  const single = meals.length === 1 ? meals[0] : undefined
  const [portion, setPortion] = useState(String(single?.servings ?? 1))
  return (
    <Card className="form-card">
      <PlannerFormHeading
        title={t(single ? 'planning.logMeal' : 'planning.logDay')}
      />
      <form
        className="data-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void run(
            () =>
              planner.logPlannedMeals(
                meals.map(({ id }) => id),
                single ? parseDecimal(portion) : undefined,
              ),
            onSaved,
          )
        }}
      >
        <ul className="recipe-ingredients">
          {meals.map(({ id, recipe, servings }) => (
            <li key={id}>
              <span>{textFor(recipe.name, language)}</span>
              {!single && (
                <strong>
                  {t('planning.planAmount', { value: number(servings) })}
                </strong>
              )}
            </li>
          ))}
        </ul>
        {single && (
          <>
            <label className="form-field">
              <span>{t('planning.logPortion')}</span>
              <input
                inputMode="decimal"
                value={portion}
                disabled={pending}
                onChange={(event) => setPortion(event.target.value)}
                required
              />
            </label>
            {parseDecimal(portion) > 0 && (
              <NutrientValues
                nutrients={scaledNutrients(
                  single.recipe.perServing,
                  parseDecimal(portion),
                )}
              />
            )}
          </>
        )}
        <ActionError message={message} />
        <div className="form-actions">
          <button
            className="action action-secondary"
            type="button"
            disabled={pending}
            onClick={onClose}
          >
            {t('common.cancel')}
          </button>
          <button className="action" type="submit" disabled={pending}>
            {t(pending ? 'common.saving' : 'planning.logConfirm')}
          </button>
        </div>
      </form>
    </Card>
  )
}

export function PreferencesForm({
  value,
  onClose,
  onSaved,
}: {
  value: PlannerPreferences
  onClose: () => void
  onSaved: () => void
}) {
  const { t, number } = useLocale()
  const { planner } = useNutritionRepository()
  const { run, pending, message } = usePlannerAction()
  const [count, setCount] = useState(value.slots.length)
  return (
    <Card className="form-card">
      <PlannerFormHeading title={t('planning.preferences')} />
      <form
        className="data-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          void run(
            () =>
              planner.savePreferences({
                slots: data.getAll('slots').map(String).filter(isMealSlot),
                excluded: terms(field(data, 'excluded')),
                preferred: terms(field(data, 'preferred')),
                difficulty:
                  difficulties.find(
                    (difficulty) => difficulty === field(data, 'difficulty'),
                  ) ?? 'any',
                variety:
                  field(data, 'variety') === 'high' ? 'high' : 'balanced',
              }),
            onSaved,
          )
        }}
        onChange={(event) =>
          setCount(new FormData(event.currentTarget).getAll('slots').length)
        }
      >
        <fieldset className="data-form form-body" disabled={pending}>
          <fieldset className="form-field">
            <legend>
              {t('planning.numberMeals')} · {number(count)}
            </legend>
            <MealCheckboxes slots={value.slots} />
          </fieldset>
          <label className="form-field">
            <span>{t('planning.excluded')}</span>
            <input
              name="excluded"
              maxLength={360}
              defaultValue={value.excluded.join(', ')}
            />
          </label>
          <label className="form-field">
            <span>{t('planning.preferred')}</span>
            <input
              name="preferred"
              maxLength={360}
              defaultValue={value.preferred.join(', ')}
            />
          </label>
          <p className="field-hint">{t('planning.termsHint')}</p>
          <div className="form-columns">
            <Select
              label={t('planning.maxDifficulty')}
              name="difficulty"
              defaultValue={value.difficulty}
              options={['any', ...difficulties].map((entry) => ({
                value: entry,
                label: t(`planning.${entry}`),
              }))}
            />
            <Select
              label={t('planning.variety')}
              name="variety"
              defaultValue={value.variety}
              options={['balanced', 'high'].map((entry) => ({
                value: entry,
                label: t(`planning.${entry}`),
              }))}
            />
          </div>
        </fieldset>
        <ActionError message={message} />
        <div className="form-actions">
          <button
            className="action action-secondary"
            type="button"
            disabled={pending}
            onClick={onClose}
          >
            {t('common.cancel')}
          </button>
          <button className="action" type="submit" disabled={pending}>
            {t(pending ? 'common.saving' : 'common.save')}
          </button>
        </div>
      </form>
    </Card>
  )
}

export function PlanDateForm({
  mode,
  from,
  to,
  onClose,
  onSubmit,
  pending,
}: {
  mode: 'copy' | 'range'
  from: string
  to: string
  onClose: () => void
  onSubmit: (first: string, last: string) => void
  pending: boolean
}) {
  const { t } = useLocale()
  const { run, message } = usePlannerAction()
  return (
    <Card className="form-card">
      <PlannerFormHeading
        title={t(
          mode === 'copy'
            ? from === to
              ? 'planning.copyDay'
              : 'planning.copyWeek'
            : 'planning.generateRange',
        )}
      />
      <p className="field-hint">
        {t(mode === 'copy' ? 'planning.copyHint' : 'planning.generationHint')}
      </p>
      <form
        className="data-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          void run(async () => {
            const first = field(data, 'from')
            const last = mode === 'range' ? field(data, 'to') : first
            assertPlanDay(first)
            assertPlanDay(last)
            onSubmit(first, last)
          })
        }}
      >
        <DatePicker
          label={t(mode === 'copy' ? 'planning.destination' : 'planning.from')}
          name="from"
          defaultValue={mode === 'copy' ? shiftDay(to, 1) : from}
          disabled={pending}
        />
        {mode === 'range' && (
          <DatePicker
            label={t('planning.to')}
            name="to"
            defaultValue={to}
            disabled={pending}
          />
        )}
        <ActionError message={message} />
        <div className="form-actions">
          <button
            className="action action-secondary"
            type="button"
            disabled={pending}
            onClick={onClose}
          >
            {t('common.cancel')}
          </button>
          <button className="action" type="submit" disabled={pending}>
            {t(
              pending
                ? 'common.saving'
                : mode === 'copy'
                  ? from === to
                    ? 'planning.copyDay'
                    : 'planning.copyWeek'
                  : 'planning.generate',
            )}
          </button>
        </div>
      </form>
    </Card>
  )
}
