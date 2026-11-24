import { createContext, useContext } from 'react'
import type { NutritionRepository } from '../services/storage/repository'

export const NutritionContext = createContext<NutritionRepository | null>(null)

export function useNutritionRepository() {
  const repository = useContext(NutritionContext)
  if (!repository) throw new Error('Nutrition repository is unavailable')
  return repository
}
