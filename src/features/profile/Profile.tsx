import { Select } from '../../components/ui/Select'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { useProfileSettings } from '../../app/profile-context'
import { PageHeader } from '../../components/shared/PageHeader'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'
import { nutritionRepository } from '../../services/storage/indexeddb'
import type { Language } from '../../types/nutrition'
import { ProfileForm } from '../onboarding/ProfileForm'
import { AccountPanel } from '../auth/AccountPanel'
import { GoalTargets } from './GoalTargets'
import pkg from '../../../package.json' with { type: 'json' }

export function Component() {
  const settings = useProfileSettings()
  const { profile } = settings
  const { hash } = useLocation()
  const { t, number, language, i18n } = useLocale()
  const [editing, setEditing] = useState<'personal' | 'goals'>()
  const [configureAutomatic, setConfigureAutomatic] = useState(false)
  const [saved, setSaved] = useState(false)
  const [savingLanguage, setSavingLanguage] = useState(false)
  const [languageError, setLanguageError] = useState(false)

  useEffect(() => {
    if (hash !== '#nutrition-targets' || editing) return
    const request = requestAnimationFrame(() =>
      document
        .getElementById('nutrition-targets')
        ?.scrollIntoView({ block: 'start' }),
    )
    return () => cancelAnimationFrame(request)
  }, [hash, editing])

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

  function edit(section: 'personal' | 'goals', automatic = false) {
    setSaved(false)
    setConfigureAutomatic(automatic)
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
            settings={settings}
            configureAutomatic={configureAutomatic}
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
              {profile ? (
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
              ) : (
                <p className="field-hint">{t('targetModes.needsProfile')}</p>
              )}
              <button
                type="button"
                className="action action-secondary"
                onClick={() => edit('personal')}
              >
                {t('profile.editPersonal')}
              </button>
            </Card>
            {profile && (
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
                </dl>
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
            )}
            <GoalTargets
              settings={settings}
              onConfigureAutomatic={() => edit('goals', true)}
            />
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
