import { useRef, useState } from 'react'
import { useLocale } from '../../i18n/useLocale'
import { nutritionRepository } from '../../services/storage/indexeddb'
import { ingredientUnits } from '../../types/planner'
import type { IngredientUnit, LocalizedText } from '../../types/planner'
import type { Language } from '../../types/nutrition'
import { DomainError } from '../../utils/DomainError'

export const planner = nutritionRepository.planner
export const loadRecipes = () => planner.listRecipes()
export const loadPreferences = () => planner.getPreferences()
export const loadShopping = () => planner.listShopping()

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

export function usePlannerAction() {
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
