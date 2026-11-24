import { useEffect, useState } from 'react'
import { useNutritionRepository } from '../app/nutrition-context'

type QueryResult<T> =
  { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error' }

export function useStoredData<T>(query: () => Promise<T>) {
  const nutritionRepository = useNutritionRepository()
  const [attempt, setAttempt] = useState(0)
  const [snapshot, setSnapshot] = useState<{
    query: typeof query
    attempt: number
    result: QueryResult<T>
  }>()
  useEffect(
    () =>
      nutritionRepository.observe(
        query,
        (value) =>
          setSnapshot({ query, attempt, result: { kind: 'ready', value } }),
        () => setSnapshot({ query, attempt, result: { kind: 'error' } }),
      ),
    [query, attempt, nutritionRepository],
  )

  const result: QueryResult<T> =
    snapshot?.query === query && snapshot.attempt === attempt
      ? snapshot.result
      : { kind: 'loading' }
  return { result, retry: () => setAttempt((value) => value + 1) }
}
