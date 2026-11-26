import '@fontsource-variable/manrope'
import './styles/app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { router } from './app/router'
import { localization } from './i18n'
import { nutritionRepository } from './services/storage/indexeddb'
import { initializeAuth } from './services/supabase/client'
import { reportDevelopmentError } from './utils/development-diagnostics'
import { OfflineStatus } from './components/shared/OfflineStatus'
import { PwaUpdate } from './components/shared/PwaUpdate'

async function start() {
  const { instance, ready } = localization
  const authReady = initializeAuth().catch(() => {})
  await ready
  const saved = await nutritionRepository.getLanguage().catch((issue) => {
    reportDevelopmentError('storage.language', issue)
    return undefined
  })
  if (saved) await instance.changeLanguage(saved)
  const updateDocument = () => {
    document.documentElement.lang = instance.resolvedLanguage ?? 'en'
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute('content', instance.t('common.description'))
  }
  updateDocument()
  instance.on('languageChanged', updateDocument)
  nutritionRepository.observe(
    () => nutritionRepository.getLanguage(),
    (language) => {
      if (language && instance.resolvedLanguage !== language)
        void instance.changeLanguage(language)
    },
    () => {},
  )

  const root = document.getElementById('root')
  if (!root) throw new Error('Missing application root')
  await authReady
  // React Router reports errors caught by the route boundary via onError.
  createRoot(root, { onCaughtError: () => {} }).render(
    <StrictMode>
      <OfflineStatus />
      {window.isSecureContext && 'serviceWorker' in navigator && <PwaUpdate />}
      <RouterProvider
        router={router}
        onError={(issue) => reportDevelopmentError('route', issue)}
      />
    </StrictMode>,
  )
}

void start()
