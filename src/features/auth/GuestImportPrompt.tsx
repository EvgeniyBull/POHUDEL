import { useRef, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'
import type { DiarySyncState } from '../../app/diary-sync-context'
import { reportDevelopmentError } from '../../utils/development-diagnostics'

export function GuestImportPrompt({
  sync,
  onContinue,
}: {
  sync: DiarySyncState
  onContinue: () => void
}) {
  const { t, number } = useLocale()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)
  const snapshot = sync.snapshot
  const ready =
    !!snapshot?.lastSuccess &&
    sync.mode !== 'offline' &&
    sync.mode !== 'error' &&
    sync.mode !== 'session'

  async function act(work: () => Promise<void>, finish: boolean) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setFailed(false)
    try {
      await work()
      if (finish) onContinue()
    } catch (issue) {
      reportDevelopmentError('onboarding.guestImport', issue)
      setFailed(true)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <main className="setup-content">
      <Card className="form-card">
        <div className="data-form">
          <h1>{t('diarySync.guestTitle')}</h1>
          {sync.guestReadError ? (
            <p role="alert">{t('diarySync.guestReadFailed')}</p>
          ) : (
            <>
              <p>{t('guestSetup.found')}</p>
              <p className="field-hint">{t('diarySync.guestConsent')}</p>
              {sync.guestSummary && (
                <dl className="guest-summary">
                  {Object.entries(sync.guestSummary.categories).map(
                    ([key, count]) => (
                      <div key={key}>
                        <dt>{t(`guestSetup.categories.${key}`)}</dt>
                        <dd>{number(count)}</dd>
                      </div>
                    ),
                  )}
                </dl>
              )}
              <p role="status" className="field-hint">
                {t(
                  ready
                    ? snapshot.cloudHasData
                      ? 'diarySync.guestCloudExisting'
                      : 'diarySync.guestCloudEmpty'
                    : sync.mode === 'offline' ||
                        sync.mode === 'session' ||
                        sync.mode === 'error'
                      ? 'guestSetup.cloudUnavailable'
                      : 'diarySync.guestCloudChecking',
                )}
              </p>
            </>
          )}
          {failed && (
            <p role="alert" className="form-error">
              {t('guestSetup.failed')}
            </p>
          )}
          <div className="form-actions">
            {sync.guestReadError ? (
              <button
                className="action"
                type="button"
                onClick={sync.retryGuestData}
              >
                {t('common.retry')}
              </button>
            ) : (
              <button
                className="action"
                type="button"
                disabled={busy || !ready}
                onClick={() =>
                  void act(async () => {
                    const result = await sync.importGuest()
                    if (!result.imported) await sync.journal.deferGuestImport()
                  }, true)
                }
              >
                {t(busy ? 'common.saving' : 'guestSetup.transfer')}
              </button>
            )}
            {!sync.guestReadError && !ready && sync.mode === 'error' && (
              <button
                className="action action-secondary"
                type="button"
                disabled={busy}
                onClick={() => void act(sync.retry, false)}
              >
                {t('common.retry')}
              </button>
            )}
            <button
              className="action action-secondary"
              type="button"
              disabled={busy}
              onClick={onContinue}
            >
              {t('diarySync.guestLater')}
            </button>
            <button
              className="text-link"
              type="button"
              disabled={busy}
              onClick={() =>
                void act(() => sync.journal.deferGuestImport(), true)
              }
            >
              {t('guestSetup.continueWithout')}
            </button>
          </div>
        </div>
      </Card>
    </main>
  )
}
