import { useNutritionRepository } from '../../app/nutrition-context'
import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Card } from '../../components/ui/Card'
import { DatePicker } from '../../components/ui/DatePicker'
import { useLocale } from '../../i18n/useLocale'
import {
  assertPlanDay,
  planDays,
  weekStart,
} from '../../services/planner/planning'
import type { MealSlot, Nutrients } from '../../types/nutrition'
import type {
  PlannedMeal,
  PlannerPreferences,
  Recipe,
} from '../../types/planner'
import { dateFromKey, shiftDay } from '../../utils/local-date'
import { ActionError } from './PlannerControls'
import { PlanDayCard } from './PlanDayCard'
import {
  PlanDateForm,
  PlannedLogForm,
  PlanMealForm,
  PreferencesForm,
} from './PlanForms'
import type { Assignment } from './PlanForms'
import { field, usePlannerAction } from './planner-ui'

type Panel =
  | { kind: 'assign'; assignment: Assignment }
  | { kind: 'log'; meals: PlannedMeal[] }
  | { kind: 'copy' | 'range' | 'clear' | 'preferences' }

type Feedback = { key: string; values?: Record<string, number> }

export function PlanView({
  day,
  today,
  mode,
  meals,
  recipes,
  preferences,
  target,
  onDay,
  onMode,
  onRecipe,
}: {
  day: string
  today: string
  mode: 'day' | 'week'
  meals: PlannedMeal[]
  recipes: Recipe[]
  preferences: PlannerPreferences
  target: Nutrients | null
  onDay: (value: string, mode?: 'day' | 'week') => void
  onMode: (value: 'day' | 'week') => void
  onRecipe: (id: string) => void
}) {
  const { t, day: formatDay, calendarDate } = useLocale()
  const { planner } = useNutritionRepository()
  const { run, pending, message } = usePlannerAction()
  const [panel, setPanel] = useState<Panel>()
  const [feedback, setFeedback] = useState<Feedback>()
  const [dateError, setDateError] = useState(false)
  const weekly = mode === 'week'
  const from = weekly ? weekStart(day) : day
  const to = weekly ? shiftDay(from, 6) : day
  const days = planDays(from, to)
  const dayMeals = meals.filter((row) => row.day === day)
  const currentMeals = weekly ? meals : dayMeals

  function open(next: Panel) {
    setFeedback(undefined)
    setPanel(next)
  }

  function done(key: string, values?: Record<string, number>) {
    setFeedback({ key, values })
    setPanel(undefined)
  }

  function generate(first = from, last = to, slot?: MealSlot) {
    if (!target) return
    void run(
      () => planner.generatePlan(first, last, target, slot),
      (result) => {
        done('planning.generationResult', result)
      },
    )
  }

  function switchDay(value: string, view?: 'day' | 'week') {
    setPanel(undefined)
    setDateError(false)
    setFeedback(undefined)
    onDay(value, view)
  }

  return (
    <section className="feature-stack">
      <Card className="planner-toolbar">
        <div className="planner-card-heading">
          <h2>
            <CalendarDays size={20} aria-hidden="true" />
            {weekly
              ? `${calendarDate(dateFromKey(from))} – ${calendarDate(dateFromKey(to))}`
              : formatDay(dateFromKey(day))}
          </h2>
          <div
            className="segmented"
            role="group"
            aria-label={t('planning.plan')}
          >
            <button
              className="action action-secondary"
              type="button"
              aria-pressed={!weekly}
              onClick={() => {
                setPanel(undefined)
                onMode('day')
              }}
            >
              {t('planning.day')}
            </button>
            <button
              className="action action-secondary"
              type="button"
              aria-pressed={weekly}
              onClick={() => {
                setPanel(undefined)
                onMode('week')
              }}
            >
              {t('planning.week')}
            </button>
          </div>
        </div>
        <div className="day-actions">
          <button
            className="action action-secondary"
            type="button"
            onClick={() => switchDay(shiftDay(day, weekly ? -7 : -1))}
            disabled={day <= (weekly ? '0001-01-07' : '0001-01-01')}
          >
            {t(weekly ? 'planning.previousWeek' : 'diary.previous')}
          </button>
          <button
            className="action action-secondary"
            type="button"
            onClick={() => switchDay(today)}
            disabled={day === today}
          >
            {t('common.today')}
          </button>
          <button
            className="action action-secondary"
            type="button"
            disabled={day >= (weekly ? '9999-12-19' : '9999-12-24')}
            onClick={() => switchDay(shiftDay(day, weekly ? 7 : 1))}
          >
            {t(weekly ? 'planning.nextWeek' : 'diary.next')}
          </button>
        </div>
        <form
          key={day}
          noValidate
          className="diary-date"
          onSubmit={(event) => {
            event.preventDefault()
            const date = field(new FormData(event.currentTarget), 'date')
            try {
              assertPlanDay(date)
              if (date > '9999-12-24') throw new Error('Date exceeds range')
              switchDay(date)
            } catch {
              setDateError(true)
            }
          }}
        >
          <DatePicker
            label={t('planning.onDate')}
            name="date"
            defaultValue={day}
            max="9999-12-24"
          />
          <button className="action action-secondary" type="submit">
            {t('diary.viewDate')}
          </button>
        </form>
        {dateError && <ActionError message={t('planning.invalidDate')} />}
        <div
          className="recipe-actions"
          role="group"
          aria-label={t('planning.operations')}
        >
          <button
            className="action"
            type="button"
            disabled={!target || pending}
            onClick={() => generate()}
          >
            {t(
              currentMeals.length
                ? weekly
                  ? 'planning.regenWeek'
                  : 'planning.regenDay'
                : 'planning.generate',
            )}
          </button>
          <button
            className="action action-secondary"
            type="button"
            disabled={!target || pending}
            onClick={() => open({ kind: 'range' })}
          >
            {t('planning.generateRange')}
          </button>
          <button
            className="action action-secondary"
            type="button"
            disabled={pending}
            onClick={() => open({ kind: 'preferences' })}
          >
            {t('planning.preferences')}
          </button>
          <button
            className="action action-secondary"
            type="button"
            disabled={!currentMeals.length || pending}
            onClick={() => open({ kind: 'copy' })}
          >
            {t(weekly ? 'planning.copyWeek' : 'planning.copyDay')}
          </button>
          <button
            className="action action-secondary"
            type="button"
            disabled={!currentMeals.length || pending}
            onClick={() => open({ kind: 'clear' })}
          >
            {t(weekly ? 'planning.clearWeek' : 'planning.clearDay')}
          </button>
          {!weekly && day <= today && (
            <button
              className="action action-secondary"
              type="button"
              disabled={pending || !dayMeals.some((meal) => !meal.logged)}
              onClick={() => open({ kind: 'log', meals: dayMeals })}
            >
              {t('planning.logDay')}
            </button>
          )}
        </div>
        <p className="field-hint">
          {t(target ? 'planning.generationHint' : 'planning.targetRequired')}
        </p>
        {!target && (
          <Link className="text-link" to={paths.targets}>
            {t('targetModes.configure')}
          </Link>
        )}
        {feedback && (
          <p role="status">{t(feedback.key, feedback.values ?? {})}</p>
        )}
        <ActionError message={message} />
      </Card>
      {panel?.kind === 'preferences' && (
        <PreferencesForm
          value={preferences}
          onClose={() => setPanel(undefined)}
          onSaved={() => done('planning.saved')}
        />
      )}
      {panel?.kind === 'assign' && (
        <PlanMealForm
          key={panel.assignment.meal?.id ?? panel.assignment.slot}
          assignment={panel.assignment}
          recipes={recipes}
          onClose={() => setPanel(undefined)}
          onSaved={() => done('planning.saved')}
        />
      )}
      {panel?.kind === 'log' && (
        <PlannedLogForm
          meals={panel.meals}
          onClose={() => setPanel(undefined)}
          onSaved={(result) => done('planning.loggedResult', result)}
        />
      )}
      {(panel?.kind === 'copy' || panel?.kind === 'range') && (
        <PlanDateForm
          key={panel.kind}
          mode={panel.kind}
          from={from}
          to={to}
          pending={pending}
          onClose={() => setPanel(undefined)}
          onSubmit={(first, last) => {
            if (panel.kind === 'range') generate(first, last)
            else
              void run(
                () =>
                  planner.copyPlan(
                    from,
                    weekly ? weekStart(first) : first,
                    weekly ? 7 : 1,
                  ),
                (result) => done('planning.copyResult', result),
              )
          }}
        />
      )}
      {panel?.kind === 'clear' && (
        <Card className="form-card">
          <p>{t('planning.clearPlanConfirm')}</p>
          <div className="form-actions">
            <button
              className="action action-secondary"
              type="button"
              disabled={pending}
              onClick={() => setPanel(undefined)}
            >
              {t('common.cancel')}
            </button>
            <button
              className="action"
              type="button"
              disabled={pending}
              onClick={() =>
                void run(
                  () => planner.clearPlan(from, to),
                  () => done('planning.cleared'),
                )
              }
            >
              {t('planning.clearConfirm')}
            </button>
          </div>
        </Card>
      )}
      <div className={weekly ? 'week-grid' : 'feature-stack'}>
        {days.map((date) => (
          <PlanDayCard
            key={date}
            date={date}
            today={today}
            weekly={weekly}
            pending={pending}
            target={target}
            recipes={recipes}
            entries={meals.filter((row) => row.day === date)}
            onOpen={() => switchDay(date, 'day')}
            onRecipe={onRecipe}
            onAssign={(assignment) => open({ kind: 'assign', assignment })}
            onLog={(row) => open({ kind: 'log', meals: [row] })}
            onRegenerate={(slot) => generate(date, date, slot)}
            onLock={(row) =>
              void run(() => planner.setLocked(row.id, !row.locked))
            }
            onRemove={(row) =>
              void run(
                () => planner.removePlannedMeal(row.id),
                () => done('planning.saved'),
              )
            }
          />
        ))}
      </div>
    </section>
  )
}
import { Link } from 'react-router'
import { paths } from '../../app/routes'
