import { useLocale } from '../../i18n/useLocale'
import { CircleUserRound } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigation } from 'react-router'
import { useEffect, useRef } from 'react'
import { paths } from '../../app/routes'
import { PwaUpdate } from '../shared/PwaUpdate'
import { Skeleton } from '../ui/Skeleton'
import { Navigation } from './Navigation'

export function AppShell() {
  const { t } = useLocale()
  const { pathname } = useLocation()
  const { state } = useNavigation()
  const main = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)

  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    main.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {t('common.skip')}
      </a>
      <header className="topbar">
        <Link
          to={paths.home}
          className="brand"
          aria-label={t('common.brandHome')}
        >
          <img src="/icons/brand-128.png" width="42" height="42" alt="" />
          <span>POHUDEL</span>
        </Link>
        <NavLink
          to={paths.profile}
          className="profile-link"
          aria-label={t('profile.settings')}
        >
          <CircleUserRound size={22} aria-hidden="true" />
          <span>{t('navigation.profile')}</span>
        </NavLink>
      </header>
      <Navigation />
      <main
        id="main-content"
        ref={main}
        tabIndex={-1}
        className="main-content"
        aria-busy={state === 'loading'}
      >
        <PwaUpdate />
        {state === 'loading' ? (
          <Skeleton />
        ) : (
          <div className="screen" key={pathname}>
            <Outlet />
          </div>
        )}
      </main>
    </div>
  )
}
