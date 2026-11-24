import type { ReactNode } from 'react'

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children?: ReactNode
}) {
  return (
    <header className="page-heading">
      <div>
        <p className="page-context">{description}</p>
        <h1>{title}</h1>
      </div>
      {children}
    </header>
  )
}
