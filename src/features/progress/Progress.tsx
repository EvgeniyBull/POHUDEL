import { useProfileSettings } from '../../app/profile-context'
import { PageHeader } from '../../components/shared/PageHeader'
import { useLocalDay } from '../../hooks/useLocalDay'
import { useLocale } from '../../i18n/useLocale'
import { localDateKey } from '../../utils/local-date'
import { NutritionProgress } from './NutritionProgress'
import { WeightProgress } from './WeightProgress'

export function Component() {
  const { t } = useLocale()
  const { plan, profile } = useProfileSettings()
  const today = localDateKey(useLocalDay())
  return (
    <>
      <PageHeader
        title={t('navigation.progress')}
        description={t('progress.context')}
      />
      <div className="progress-layout">
        <WeightProgress
          today={today}
          goal={plan.kind === 'calculated' ? profile.goal : undefined}
        />
        <NutritionProgress
          today={today}
          target={plan.kind === 'calculated' ? plan.nutrients : null}
        />
      </div>
    </>
  )
}
