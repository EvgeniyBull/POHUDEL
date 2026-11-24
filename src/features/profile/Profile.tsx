import { Select } from '../../components/ui/Select'
import { useState } from 'react'
import { useProfileSettings } from '../../app/profile-context'
import { NutrientValues } from '../../components/shared/NutrientValues'
import { PageHeader } from '../../components/shared/PageHeader'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'
import { nutritionRepository } from '../../services/storage/indexeddb'
import type { Language } from '../../types/nutrition'
import { ProfileForm } from '../onboarding/ProfileForm'
import { AccountPanel } from '../auth/AccountPanel'
import pkg from '../../../package.json' with { type: 'json' }

export function Component() {
  const { profile, plan } = useProfileSettings()
  const { t, number, language, i18n } = useLocale()
  const [editing, setEditing] = useState<'personal' | 'goals'>()
  const [saved, setSaved] = useState(false)
  const [savingLanguage, setSavingLanguage] = useState(false)
  const [languageError, setLanguageError] = useState(false)

  async function changeLanguage(next: Language) {
    setSavingLanguage(true)
    setLanguageError(false)
    try {
      await nutritionRepository.setLanguage(next)
      await i18n.changeLanguage(next)
    } catch {
      setLanguageError(true)
    } finally {
      setSavingLanguage(false)
    }
  }

  function edit(section: 'personal' | 'goals') {
    setSaved(false)
    setEditing(section)
  }

  return (
    <>
      <PageHeader
        title={t('profile.settings')}
        description={t('profile.account')}
      />
      {saved && (
        <p className="feature-feedback" role="status">
          {t('profile.saved')}
        </p>
      )}
      <div className="feature-stack">
        <AccountPanel />
        {editing ? (
          <ProfileForm
            key={editing}
            section={editing}
            profile={profile}
            onCancel={() => setEditing(undefined)}
            onSaved={() => {
              setEditing(undefined)
              setSaved(true)
            }}
          />
        ) : (
          <>
            <Card className="form-card">
              <h2>{t('profile.personal')}</h2>
              <dl className="profile-details">
                <div>
                  <dt>{t('profile.sex')}</dt>
                  <dd>{t(`profile.${profile.sex}`)}</dd>
                </div>
                <div>
                  <dt>{t('profile.age')}</dt>
                  <dd>{t('profile.ageValue', { count: profile.age })}</dd>
                </div>
                <div>
                  <dt>{t('profile.height')}</dt>
                  <dd>
                    {number(profile.heightCm)} {t('common.cm')}
                  </dd>
                </div>
                <div>
                  <dt>{t('profile.weight')}</dt>
                  <dd>
                    {number(profile.weightKg)} {t('common.kg')}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                className="action action-secondary"
                onClick={() => edit('personal')}
              >
                {t('profile.editPersonal')}
              </button>
            </Card>
            <Card className="form-card">
              <h2>{t('profile.nutrition')}</h2>
              <dl className="profile-details">
                <div>
                  <dt>{t('profile.goal')}</dt>
                  <dd>{t(`goals.${profile.goal}`)}</dd>
                </div>
                <div>
                  <dt>{t('profile.activity')}</dt>
                  <dd>{t(`activity.${profile.activity}`)}</dd>
                </div>
                <div>
                  <dt>{t('profile.rate')}</dt>
                  <dd>
                    {profile.weeklyRateKg
                      ? t('common.weekRate', {
                          value: number(profile.weeklyRateKg),
                        })
                      : t('profile.noRate')}
                  </dd>
                </div>
                {plan.kind === 'calculated' && (
                  <>
                    <div>
                      <dt>{t('profile.resting')}</dt>
                      <dd>
                        {t('common.kcalDay', {
                          value: number(Math.round(plan.bmr)),
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('profile.maintenance')}</dt>
                      <dd>
                        {t('common.kcalDay', {
                          value: number(Math.round(plan.tdee)),
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('dashboard.target')}</dt>
                      <dd>
                        {number(plan.nutrients.calories)} {t('common.kcal')}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {plan.kind === 'calculated' ? (
                <>
                  <NutrientValues
                    nutrients={plan.nutrients}
                    includeCalories={false}
                  />
                  {plan.rateLimited && (
                    <p className="field-hint">{t('onboarding.rateLimited')}</p>
                  )}
                </>
              ) : (
                <p className="field-hint">{t(`onboarding.${plan.reason}`)}</p>
              )}
              <div className="form-actions">
                <button
                  type="button"
                  className="action action-secondary"
                  onClick={() => edit('goals')}
                >
                  {t('profile.editGoals')}
                </button>
              </div>
            </Card>
          </>
        )}
        <Card className="form-card">
          <h2>{t('profile.application')}</h2>
          <div className="data-form">
            <Select
              label={t('profile.language')}
              value={language}
              disabled={savingLanguage}
              onChange={(next) => {
                if (next === 'ru' || next === 'en') void changeLanguage(next)
              }}
              options={[
                { value: 'en', label: t('profile.english'), lang: 'en' },
                { value: 'ru', label: t('profile.russian'), lang: 'ru' },
              ]}
            />
            {languageError && (
              <p className="form-error" role="alert">
                {t('profile.languageError')}
              </p>
            )}
            <p className="field-hint">
              POHUDEL · {t('profile.info', { version: pkg.version })}
            </p>
          </div>
        </Card>
      </div>
    </>
  )
}
