import { useLocale } from '../../i18n/useLocale'
import { NavLink } from 'react-router'
import { paths, primaryNavigation } from '../../app/routes'

export function Navigation() {
  const { t } = useLocale()
  return (
    <nav className="navigation" aria-label={t('navigation.main')}>
      {primaryNavigation.map(({ to, icon: Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          end={to === paths.home}
          className={to === paths.scanner ? 'nav-scanner' : undefined}
        >
          <span className="nav-icon">
            <Icon size={20} aria-hidden="true" />
          </span>
          <span>{t(label)}</span>
        </NavLink>
      ))}
    </nav>
  )
}
