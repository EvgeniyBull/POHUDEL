import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Card } from '../../components/ui/Card'
import { useNutritionRepository } from '../../app/nutrition-context'
import { useLocale } from '../../i18n/useLocale'
import { goalMode, selectedPlan } from '../../services/nutrition/goal-targets'
import type { GoalSelection } from '../../services/nutrition/goal-targets'
import type { ProfileSettings, TargetPlan } from '../../types/nutrition'
import {
  draftTargets,
  GoalFields,
  GoalSummary,
  readTargets,
} from './GoalFields'

export function GoalTargets({
  settings,
  onConfigureAutomatic,
}: {
  settings: ProfileSettings
  onConfigureAutomatic: () => void
}) {
  const { t, errorText } = useLocale()
  const repository = useNutritionRepository()
  const [mode, setMode] = useState(() => goalMode(settings))
  const [draft, setDraft] = useState(() =>
    draftTargets(
      settings.goals?.custom ??
        (settings.plan.kind === 'custom' ? settings.plan.nutrients : undefined),
    ),
  )
  const [review, setReview] = useState<{
    selection: GoalSelection
    plan: TargetPlan
    expected: ProfileSettings
  }>()
  const [error, setError] = useState<unknown>()
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)
  const working = useRef(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (working.current) return
    setSaved(false)
    setError(undefined)
    try {
      if (!review) {
        if (
          mode === 'automatic' &&
          (!settings.profile ||
            settings.profile.targetPreference === 'tracking-only')
        ) {
          onConfigureAutomatic()
          return
        }
        const selection = {
          mode,
          ...(mode === 'custom' ? { custom: readTargets(draft) } : {}),
        }
        setReview({
          selection,
          plan: selectedPlan(settings.profile, selection),
          expected: settings,
        })
        return
      }
      working.current = true
      setPending(true)
      await repository.saveGoalSelection(review.selection, review.expected)
      setReview(undefined)
      setSaved(true)
    } catch (issue) {
      setError(issue)
      setReview(undefined)
    } finally {
      working.current = false
      setPending(false)
    }
  }

  return (
    <section id="nutrition-targets" className="target-anchor">
      <Card className="form-card">
        <h2>{t('targetModes.heading')}</h2>
        <p className="field-hint">{t(`targetModes.${goalMode(settings)}`)}</p>
        {!review && <GoalSummary plan={settings.plan} />}
        <form
          className="data-form"
          noValidate
          onSubmit={(event) => void submit(event)}
        >
          {review ? (
            <>
              <GoalSummary plan={review.plan} />
              <p className="field-hint">{t('targetModes.effective')}</p>
            </>
          ) : (
            <GoalFields
              mode={mode}
              onMode={setMode}
              draft={draft}
              onDraft={setDraft}
            />
          )}
          {error !== undefined && (
            <p className="form-error" role="alert">
              {errorText(error, 'errors.saveProfile')}
            </p>
          )}
          {saved && <p role="status">{t('profile.saved')}</p>}
          <div className="form-actions">
            {review && (
              <button
                type="button"
                className="action action-secondary"
                disabled={pending}
                onClick={() => setReview(undefined)}
              >
                {t('common.back')}
              </button>
            )}
            <button className="action" type="submit" disabled={pending}>
              {t(review ? 'common.save' : 'common.continue')}
            </button>
          </div>
        </form>
      </Card>
    </section>
  )
}
