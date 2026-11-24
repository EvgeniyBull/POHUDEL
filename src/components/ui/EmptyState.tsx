import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Card } from './Card'

export function EmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon
  title: string
  children: ReactNode
}) {
  return (
    <Card className="empty-state">
      <span className="tile-icon">
        <Icon size={24} aria-hidden="true" />
      </span>
      <h2>{title}</h2>
      <p>{children}</p>
    </Card>
  )
}
