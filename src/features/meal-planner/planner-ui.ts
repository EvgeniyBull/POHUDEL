import { useRef, useState } from 'react'
import { useLocale } from '../../i18n/useLocale'
import { ingredientUnits } from '../../types/planner'
import type { IngredientUnit, LocalizedText } from '../../types/planner'
import type { Language } from '../../types/nutrition'
import { DomainError } from '../../utils/DomainError'
import { reportDevelopmentError } from '../../utils/development-diagnostics'

export function field(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim()
}

export function terms(value: string) {
  return [
    ...new Set(
      value
        .split(/[,\n]+/)
        .map((term) => term.trim())
        .filter(Boolean),
    ),
  ]
}

export function localized(
  value: string,
  language: Language,
  previous?: LocalizedText,
): LocalizedText {
  return { ...previous, [language]: value }
}

export function ingredientUnit(value: string): IngredientUnit {
  const unit = ingredientUnits.find((candidate) => candidate === value)
  if (!unit)
    throw new DomainError('planning.invalidIngredient', 'Choose a valid unit.')
  return unit
}

export function usePlannerAction(operationCode = 'planner.action') {
  const { errorText } = useLocale()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>()
  const inFlight = useRef(false)

  async function run<T>(
    operation: () => Promise<T>,
    done?: (value: T) => void,
  ) {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(undefined)
    try {
      const value = await operation()
      done?.(value)
    } catch (issue) {
      reportDevelopmentError(operationCode, issue)
      setError(issue)
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return {
    run,
    pending,
    message:
      error === undefined ? '' : errorText(error, 'planning.actionError'),
  }
}
