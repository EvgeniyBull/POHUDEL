import { Link } from 'react-router'
import type { ReactNode } from 'react'

export function ActionLink({
  to,
  children,
  secondary = false,
}: {
  to: string
  children: ReactNode
  secondary?: boolean
}) {
  return (
    <Link to={to} className={secondary ? 'action action-secondary' : 'action'}>
      {children}
    </Link>
  )
}
