import { Select } from '../../components/ui/Select'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Card } from '../../components/ui/Card'
import {
  goalMode,
  planNutrients,
  selectedPlan,
} from '../../services/nutrition/goal-targets'
import type { GoalSelection } from '../../services/nutrition/goal-targets'
import {
  draftTargets,
  GoalFields,
  GoalSummary,
  readTargets,
} from '../profile/GoalFields'
import {
  activities,
  assertActivity,
  assertGoal,
  assertMeasurements,
  assertTargetPreference,
  changeRates,
  goals,
} from '../../services/nutrition/profile'
import { useNutritionRepository } from '../../app/nutrition-context'
import { useAccount } from '../../app/account-context'
import { reportDevelopmentError } from '../../utils/development-diagnostics'
import type {
  Activity,
  FormulaSex,
  GoalMode,
  NutritionGoal,
  ProfileSettings,
  TargetPlan,
  TargetPreference,
  UserProfile,
  WeeklyRate,
} from '../../types/nutrition'
import { useLocale } from '../../i18n/useLocale'
import { DomainError } from '../../utils/DomainError'
import { parseDecimal } from '../../utils/decimal'

interface Draft {
  sex: FormulaSex | ''
  age: string
  heightCm: string
  weightKg: string
  activity: Activity | ''
  goal: NutritionGoal | ''
  weeklyRateKg: string
  targetPreference: TargetPreference | ''
}

function initialDraft(profile?: UserProfile): Draft {
  return {
    sex: profile?.sex ?? '',
    age: profile ? String(profile.age) : '',
    heightCm: profile ? String(profile.heightCm) : '',
    weightKg: profile ? String(profile.weightKg) : '',
    activity: profile?.activity ?? '',
    goal: profile?.goal ?? '',
    weeklyRateKg: profile ? String(profile.weeklyRateKg) : '',
    targetPreference: profile?.targetPreference ?? '',
  }
}

function measurements(draft: Draft) {
  if (!draft.sex) throw new DomainError('errors.sex', 'Select a formula input.')
  const input = {
    sex: draft.sex,
    age: Number(draft.age),
    heightCm: parseDecimal(draft.heightCm),
    weightKg: parseDecimal(draft.weightKg),
  }
  assertMeasurements(input)
  return input
}

function goalInputs(draft: Draft) {
  if (!draft.activity || !draft.goal)
    throw new DomainError(
      'errors.activityGoal',
      'Select an activity level and a goal.',
    )
  const weeklyRateKg = Number(draft.weeklyRateKg) as WeeklyRate
  assertActivity(draft.activity)
  assertGoal(draft.goal, weeklyRateKg)
  return { activity: draft.activity, goal: draft.goal, weeklyRateKg }
}

function readProfile(draft: Draft, mode: GoalMode): UserProfile {
  const base = measurements(draft)
  const targetPreference =
    base.age < 18 || (mode !== 'automatic' && !draft.targetPreference)
      ? 'tracking-only'
      : draft.targetPreference
  if (!targetPreference)
    throw new DomainError('errors.safety', 'Select a target safety option.')
  assertTargetPreference(targetPreference)
  return { ...base, ...goalInputs(draft), targetPreference }
}

const stepTitles = [
  'onboarding.measurements',
  'onboarding.activityGoal',
  'onboarding.review',
]

export function ProfileForm({
  settings,
  section,
  onSaved,
  onCancel,
  configureAutomatic,
}: {
  settings?: ProfileSettings
  section?: 'personal' | 'goals'
  onSaved?: () => void
  onCancel?: () => void
  configureAutomatic?: boolean
}) {
  const { t, number, errorText } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const account = useAccount()
  const profile = settings?.profile ?? null
  const firstStep = section === 'goals' && profile ? 1 : 0
  const [originalSettings] = useState(settings ?? null)
  const originalProfile = originalSettings?.profile ?? null
  const [draft, setDraft] = useState(() => initialDraft(profile ?? undefined))
  const [mode, setMode] = useState<GoalMode>(() =>
    configureAutomatic || !settings ? 'automatic' : goalMode(settings),
  )
  const [custom, setCustom] = useState(() =>
    draftTargets(
      settings?.goals?.custom ??
        (settings?.plan.kind === 'custom'
          ? settings.plan.nutrients
          : undefined),
    ),
  )
  const [step, setStep] = useState(firstStep)
  const [plan, setPlan] = useState<TargetPlan>()
  const [error, setError] = useState<unknown>()
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    heading.current?.focus()
  }, [step])

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
    setError(undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    setError(undefined)
    try {
      if (step === 0 && (!section || !originalProfile)) {
        measurements(draft)
        setStep(1)
        return
      }
      const input = readProfile(draft, mode)
      const selection: GoalSelection = {
        mode,
        ...(mode === 'custom' ? { custom: readTargets(custom) } : {}),
      }
      if (step < 2) {
        setPlan(selectedPlan(input, selection))
        setStep(2)
        return
      }
      submitting.current = true
      setSaving(true)
      try {
        await nutritionRepository.saveProfile(
          input,
          originalSettings,
          selection,
        )
      } catch (issue) {
        reportDevelopmentError('onboarding.saveProfile', issue, {
          stage: 'save-local-profile',
          session: account.kind,
          localCommitted: false,
          syncQueued: false,
        })
        if (issue instanceof DomainError) throw issue
        throw new DomainError('errors.saveProfile', 'Could not save profile.')
      }
      onSaved?.()
    } catch (issue) {
      setError(issue)
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const previousCalories = settings && planNutrients(settings.plan)?.calories
  const nextCalories = plan && planNutrients(plan)?.calories

  return (
    <Card className="form-card">
      {!section && (
        <p className="page-context">
          {t('onboarding.step', { step: step + 1, total: stepTitles.length })}
        </p>
      )}
      <h2 ref={heading} tabIndex={-1}>
        {t(stepTitles[step] ?? 'onboarding.review')}
      </h2>
      <form
        noValidate
        key={step}
        className="data-form"
        onSubmit={(event) => void submit(event)}
      >
        {step === 0 && (
          <>
            <Select
              label={t('profile.sex')}
              required
              value={draft.sex}
              onChange={(value) => update('sex', value as Draft['sex'])}
              options={(['male', 'female'] as const).map((value) => ({
                value,
                label: t(`profile.${value}`),
              }))}
            />
            <label className="form-field">
              <span>{t('profile.ageYears')}</span>
              <input
                type="number"
                required
                min={1}
                max={120}
                step={1}
                inputMode="numeric"
                value={draft.age}
                onChange={(event) => update('age', event.target.value)}
              />
            </label>
            <div className="form-columns">
              <label className="form-field">
                <span>
                  {t('profile.height')} ({t('common.cm')})
                </span>
                <input
                  required
                  inputMode="decimal"
                  value={draft.heightCm}
                  onChange={(event) => update('heightCm', event.target.value)}
                />
              </label>
              <label className="form-field">
                <span>
                  {t('profile.weight')} ({t('common.kg')})
                </span>
                <input
                  required
                  inputMode="decimal"
                  value={draft.weightKg}
                  onChange={(event) => update('weightKg', event.target.value)}
                />
              </label>
            </div>
          </>
        )}
        {step === 1 && (
          <>
            {!section && (
              <GoalFields
                mode={mode}
                onMode={setMode}
                draft={custom}
                onDraft={setCustom}
              />
            )}
            <Select
              label={t('profile.activity')}
              required
              value={draft.activity}
              placeholder={t('onboarding.selectActivity')}
              onChange={(value) =>
                update('activity', value as Draft['activity'])
              }
              options={Object.keys(activities).map((value) => ({
                value,
                label: t(`activity.${value}`),
              }))}
            />
            <Select
              label={t('profile.goal')}
              required
              value={draft.goal}
              placeholder={t('onboarding.selectGoal')}
              onChange={(value) => {
                const goal = value as NutritionGoal
                setDraft((current) => ({
                  ...current,
                  goal,
                  weeklyRateKg: goal === 'maintenance' ? '0' : '',
                }))
                setError(undefined)
              }}
              options={goals.map((value) => ({
                value,
                label: t(`goals.${value}`),
              }))}
            />
            {draft.goal && draft.goal !== 'maintenance' && (
              <Select
                label={t('profile.rate')}
                required
                value={draft.weeklyRateKg}
                placeholder={t('onboarding.selectRate')}
                onChange={(value) => update('weeklyRateKg', value)}
                options={changeRates.map((rate) => ({
                  value: String(rate),
                  label: t('common.weekRate', { value: number(rate) }),
                }))}
              />
            )}
            {mode === 'automatic' && Number(draft.age) >= 18 && (
              <Select
                label={t('onboarding.safety')}
                hint={t('onboarding.safetyHint')}
                required
                value={draft.targetPreference}
                onChange={(value) =>
                  update('targetPreference', value as Draft['targetPreference'])
                }
                options={[
                  { value: 'tracking-only', label: t('onboarding.safetyYes') },
                  { value: 'standard', label: t('onboarding.safetyNo') },
                ]}
              />
            )}
          </>
        )}
        {step === 2 && plan && (
          <>
            <GoalSummary plan={plan} />
            {previousCalories !== undefined &&
              nextCalories !== undefined &&
              previousCalories !== nextCalories && (
                <p className="field-hint">
                  {t('targetModes.changed', {
                    before: number(previousCalories),
                    after: number(nextCalories),
                  })}
                </p>
              )}
            {section && (
              <p className="field-hint">{t('targetModes.effective')}</p>
            )}
          </>
        )}
        {error !== undefined && (
          <p className="form-error" role="alert">
            {errorText(error, 'errors.step')}
          </p>
        )}
        <div className="form-actions">
          {(step > firstStep || onCancel) && (
            <button
              type="button"
              className="action action-secondary"
              disabled={saving}
              onClick={() => {
                if (step === firstStep) onCancel?.()
                else {
                  setError(undefined)
                  setStep(
                    section === 'personal' && originalProfile
                      ? firstStep
                      : step - 1,
                  )
                }
              }}
            >
              {t(step > firstStep ? 'common.back' : 'common.cancel')}
            </button>
          )}
          <button type="submit" className="action" disabled={saving}>
            {t(
              step < 2
                ? 'common.continue'
                : saving
                  ? 'common.saving'
                  : section
                    ? 'profile.save'
                    : 'onboarding.finish',
            )}
          </button>
        </div>
      </form>
    </Card>
  )
}
