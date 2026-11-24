import { Select } from '../../components/ui/Select'
import {
  nutrientKeys,
  nutrientLabels,
} from '../../components/shared/NutrientValues'
import { useLocale } from '../../i18n/useLocale'
import {
  goalModes,
  macroEnergy,
  validateCustomTargets,
} from '../../services/nutrition/goal-targets'
import type { GoalMode, Nutrients, TargetPlan } from '../../types/nutrition'
import { parseDecimal } from '../../utils/decimal'

export type TargetDraft = Record<keyof Nutrients, string>

export function draftTargets(target?: Nutrients): TargetDraft {
  return {
    calories: target ? String(target.calories) : '',
    proteinGrams: target ? String(target.proteinGrams) : '',
    carbohydrateGrams: target ? String(target.carbohydrateGrams) : '',
    fatGrams: target ? String(target.fatGrams) : '',
  }
}

export function readTargets(draft: TargetDraft): Nutrients {
  const target = {
    calories: parseDecimal(draft.calories),
    proteinGrams: parseDecimal(draft.proteinGrams),
    carbohydrateGrams: parseDecimal(draft.carbohydrateGrams),
    fatGrams: parseDecimal(draft.fatGrams),
  }
  validateCustomTargets(target)
  return target
}

export function GoalFields({
  mode,
  onMode,
  draft,
  onDraft,
}: {
  mode: GoalMode
  onMode: (mode: GoalMode) => void
  draft: TargetDraft
  onDraft: (draft: TargetDraft) => void
}) {
  const { t } = useLocale()
  return (
    <>
      <Select
        label={t('targetModes.label')}
        value={mode}
        options={goalModes.map((value) => ({
          value,
          label: t(`targetModes.${value}`),
        }))}
        onChange={(value) => {
          const next = goalModes.find((item) => item === value)
          if (next) onMode(next)
        }}
      />
      {mode === 'custom' && (
        <div className="form-columns">
          {nutrientKeys.map((key) => (
            <label className="form-field" key={key}>
              <span>
                {t(nutrientLabels[key])} (
                {t(key === 'calories' ? 'common.kcal' : 'common.g')})
              </span>
              <input
                value={draft[key]}
                inputMode={key === 'calories' ? 'numeric' : 'decimal'}
                required
                onChange={(event) =>
                  onDraft({ ...draft, [key]: event.target.value })
                }
              />
            </label>
          ))}
        </div>
      )}
    </>
  )
}

export function GoalSummary({ plan }: { plan: TargetPlan }) {
  const { t, number } = useLocale()
  if (plan.kind === 'tracking-only')
    return (
      <div className="form-summary">
        <strong>{t('targetModes.unset')}</strong>
        {plan.reason !== 'none' && <p>{t(`onboarding.${plan.reason}`)}</p>}
      </div>
    )
  const { nutrients } = plan
  const energy = macroEnergy(nutrients)
  return (
    <div className="form-summary">
      <strong>
        {t('common.kcalDay', { value: number(nutrients.calories) })}
      </strong>
      <p>
        {t('dashboard.protein')} {number(nutrients.proteinGrams)}{' '}
        {t('common.g')} · {t('dashboard.carbs')}{' '}
        {number(nutrients.carbohydrateGrams)} {t('common.g')} ·{' '}
        {t('dashboard.fat')} {number(nutrients.fatGrams)} {t('common.g')}
      </p>
      {plan.kind === 'calculated' && (
        <>
          <p>
            {t('targetModes.estimate', {
              bmr: number(Math.round(plan.bmr)),
              tdee: number(Math.round(plan.tdee)),
            })}
          </p>
          {plan.rateLimited && <p>{t('onboarding.rateLimited')}</p>}
        </>
      )}
      {plan.kind === 'custom' && Math.abs(energy - nutrients.calories) > 1 && (
        <p>
          {t('targetModes.mismatch', {
            energy: number(energy),
            calories: number(nutrients.calories),
          })}
        </p>
      )}
    </div>
  )
}
