import { useState } from 'react'
import { useDiarySync } from '../../app/diary-sync-context'
import { useLocale } from '../../i18n/useLocale'
import { calculatePortion } from '../../services/nutrition/food'
import type { EntityVersion } from '../../services/supabase/sync-contract'
import { goalMode } from '../../services/nutrition/goal-targets'
import { dateFromKey } from '../../utils/local-date'

export function DiaryCloudPanel() {
  const sync = useDiarySync()
  const { t, number, language, day } = useLocale()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [emptyImport, setEmptyImport] = useState(false)
  if (!sync) return null
  const { snapshot, mode, guestCount = 0, guestReadError } = sync
  const progress = snapshot?.guestImport
  const transferRunning = !!progress?.remaining
  const status =
    mode === 'ready'
      ? snapshot?.conflicts.length
        ? 'conflict'
        : snapshot?.blocked
          ? 'error'
          : snapshot?.count
            ? 'pending'
            : snapshot?.lastSuccess
              ? 'synced'
              : 'connecting'
      : mode

  async function action(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setIssue('')
    try {
      await work()
    } catch {
      setIssue('diarySync.actionFailed')
    } finally {
      setBusy(false)
    }
  }

  function describe(change: EntityVersion | null) {
    if (!change || change.kind === 'delete') return t('diarySync.deleted')
    if (change.entity === 'settings') {
      const { profile, plan } = change.value
      const mode = t('targetModes.' + goalMode(change.value))
      const calories =
        plan.kind === 'tracking-only'
          ? t('targetModes.unset')
          : t('common.kcalDay', { value: number(plan.nutrients.calories) })
      return profile
        ? [
            mode,
            calories,
            number(profile.age),
            t('activity.' + profile.activity),
            number(profile.heightCm) + ' ' + t('common.cm'),
            number(profile.weightKg) + ' ' + t('common.kg'),
          ].join(' · ')
        : [mode, calories].join(' · ')
    }
    if (change.entity === 'weight')
      return (
        day(dateFromKey(change.value.day)) +
        ' · ' +
        number(change.value.weightKg) +
        ' ' +
        t('common.kg')
      )
    if (change.entity === 'food')
      return change.value.localizedName?.[language] ?? change.value.name
    if (change.entity === 'recipe' || change.entity === 'shoppingItem')
      return (
        change.value.name[language] ??
        change.value.name.en ??
        change.value.name.ru ??
        change.id
      )
    if (change.entity === 'plannedMeal') {
      const { recipe, day: date, slot, servings } = change.value
      return [
        recipe.name[language] ?? recipe.name.en ?? recipe.name.ru,
        day(dateFromKey(date)),
        t('meals.' + slot),
        number(servings),
      ].join(' · ')
    }
    if (change.entity === 'plannerPreferences')
      return change.value.slots.map((slot) => t('meals.' + slot)).join(' · ')
    if (change.entity !== 'diary') return change.id
    const entry = change.value
    const name = entry.food.localizedName?.[language] ?? entry.food.name
    const { calories } = calculatePortion(
      entry.food.per100g,
      entry.portionGrams,
    )
    return t('diarySync.entry', {
      name,
      day: day(dateFromKey(entry.day)),
      meal: t('meals.' + entry.slot),
      grams: number(entry.portionGrams),
      calories: number(calories),
    })
  }

  return (
    <section className="data-form" aria-labelledby="diary-cloud-heading">
      <h3 id="diary-cloud-heading">{t('diarySync.heading')}</h3>
      <p className="field-hint">{t('diarySync.scope')}</p>
      <div role="status">
        <p>{t('diarySync.' + status)}</p>
        {snapshot && (
          <p className="field-hint">
            {t('diarySync.queue', { count: snapshot.count })}
          </p>
        )}
        {snapshot?.lastSuccess !== undefined && (
          <p className="field-hint">
            {t('diarySync.lastSuccess', {
              date: new Intl.DateTimeFormat(language, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(snapshot.lastSuccess),
            })}
          </p>
        )}
        {snapshot?.issue && (
          <p className="field-hint">{t('diarySync.issue.' + snapshot.issue)}</p>
        )}
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="action action-secondary"
          disabled={busy || mode === 'offline'}
          onClick={() => void action(sync.retry)}
        >
          {t('diarySync.retry')}
        </button>
      </div>
      {snapshot?.conflicts.map(({ id, local, remote }) => (
        <div className="form-summary" key={id}>
          <strong>{t('diarySync.conflict')}</strong>
          <p>
            {t('diarySync.localVersion')} {describe(local)}
          </p>
          <p>
            {t('diarySync.cloudVersion')} {describe(remote)}
          </p>
          <div className="form-actions">
            {id === remote.id && (
              <button
                type="button"
                className="action action-secondary"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    if (
                      !(await sync.journal.resolve(
                        id,
                        remote.revision,
                        remote.id,
                        'local',
                      ))
                    )
                      setIssue('diarySync.conflictChanged')
                  })
                }
              >
                {t('diarySync.keepLocal')}
              </button>
            )}
            <button
              type="button"
              className="action action-secondary"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  if (
                    !(await sync.journal.resolve(
                      id,
                      remote.revision,
                      remote.id,
                      'cloud',
                    ))
                  )
                    setIssue('diarySync.conflictChanged')
                })
              }
            >
              {t('diarySync.keepCloud')}
            </button>
          </div>
        </div>
      ))}
      {(guestCount > 0 || progress || guestReadError) && (
        <section
          className="form-summary"
          aria-labelledby="guest-transfer-heading"
        >
          <h4 id="guest-transfer-heading">{t('diarySync.guestTitle')}</h4>
          {guestReadError && (
            <p role="alert">{t('diarySync.guestReadFailed')}</p>
          )}
          {guestCount > 0 && (
            <p>{t('diarySync.guestFound', { count: guestCount })}</p>
          )}
          {(!snapshot?.guestDeferred || confirm) && (
            <>
              <p>{t('diarySync.guestExplanation')}</p>
              <p>
                {t(
                  !snapshot?.lastSuccess
                    ? 'diarySync.guestCloudChecking'
                    : snapshot.cloudHasData
                      ? 'diarySync.guestCloudExisting'
                      : 'diarySync.guestCloudEmpty',
                )}
              </p>
            </>
          )}
          {snapshot?.guestDeferred && !confirm && (
            <p>{t('diarySync.guestDeferred')}</p>
          )}
          {confirm && <p>{t('diarySync.guestConsent')}</p>}
          {progress && (
            <div role="status">
              <p>{t('diarySync.guestProgress', progress)}</p>
              {progress.issues > 0 && (
                <p>
                  {t('diarySync.guestNeedsReview', { count: progress.issues })}
                </p>
              )}
              {progress.remaining === 0 && (
                <p>{t('diarySync.guestCompleted')}</p>
              )}
              {progress.remaining > 0 && (
                <p>
                  {t(
                    mode === 'offline'
                      ? 'diarySync.guestPaused'
                      : 'diarySync.guestWaiting',
                  )}
                </p>
              )}
            </div>
          )}
          {emptyImport && (
            <p role="status">{t('diarySync.guestAlreadyPresent')}</p>
          )}
          <div className="form-actions">
            {guestCount > 0 && !transferRunning && (
              <button
                type="button"
                className="action action-secondary"
                disabled={
                  busy ||
                  (confirm &&
                    (!snapshot?.lastSuccess ||
                      mode === 'offline' ||
                      mode === 'session'))
                }
                onClick={() => {
                  setEmptyImport(false)
                  if (!confirm) {
                    setConfirm(true)
                    return
                  }
                  void action(async () => {
                    const result = await sync.importGuest()
                    setEmptyImport(result.imported === 0)
                    setConfirm(false)
                  })
                }}
              >
                {t(
                  confirm
                    ? 'diarySync.confirmImport'
                    : 'diarySync.reviewImport',
                )}
              </button>
            )}
            {guestCount > 0 &&
              !transferRunning &&
              (!snapshot?.guestDeferred || confirm) && (
                <button
                  type="button"
                  className="action action-secondary"
                  disabled={busy}
                  onClick={() =>
                    void action(async () => {
                      await sync.journal.deferGuestImport()
                      setConfirm(false)
                    })
                  }
                >
                  {t('diarySync.guestLater')}
                </button>
              )}
            {transferRunning && (
              <button
                type="button"
                className="action action-secondary"
                disabled={busy || mode === 'offline' || mode === 'session'}
                onClick={() => void action(sync.retry)}
              >
                {t('diarySync.guestResume')}
              </button>
            )}
          </div>
        </section>
      )}
      {issue && (
        <p role="alert" className="form-error">
          {t(issue)}
        </p>
      )}
      <p className="field-hint">{t('diarySync.export')}</p>
    </section>
  )
}
