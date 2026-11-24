import { useCallback } from 'react'
import { useState } from 'react'
import { Search, Star } from 'lucide-react'
import { StorageError } from '../../components/shared/StorageError'
import { Skeleton } from '../../components/ui/Skeleton'
import { useStoredData } from '../../hooks/useStoredData'
import { useLocale } from '../../i18n/useLocale'
import { useNutritionRepository } from '../../app/nutrition-context'
import type { Food } from '../../types/nutrition'

const filters = ['search', 'recent', 'favorites'] as const

export function FoodPicker({
  selected,
  onPick,
}: {
  selected?: Food
  onPick: (food: Food) => void
}) {
  const { t, number, foodName, language } = useLocale()
  const nutritionRepository = useNutritionRepository()
  const loadFoods = useCallback(
    () => nutritionRepository.listFoods(),
    [nutritionRepository],
  )
  const { result, retry } = useStoredData(loadFoods)
  const [filter, setFilter] = useState<(typeof filters)[number]>('search')
  const [search, setSearch] = useState('')
  const [pendingFood, setPendingFood] = useState('')
  const [failed, setFailed] = useState(false)
  const words = search.trim().toLocaleLowerCase(language).split(/\s+/)
  const foods = result.kind === 'ready' ? result.value : []
  const matching = foods.filter((food) => {
    if (filter === 'favorites') return food.favorite
    if (filter === 'recent') return food.lastUsedAt !== undefined
    const names = `${foodName(food)} ${food.name}`.toLocaleLowerCase(language)
    return words.every((word) => names.includes(word))
  })
  matching.sort((a, b) =>
    filter === 'recent'
      ? (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) ||
        foodName(a).localeCompare(foodName(b), language)
      : foodName(a).localeCompare(foodName(b), language),
  )

  async function toggleFavorite(food: Food) {
    setFailed(false)
    setPendingFood(food.id)
    try {
      await nutritionRepository.setFavorite(food.id, !food.favorite)
    } catch {
      setFailed(true)
    } finally {
      setPendingFood('')
    }
  }

  return (
    <>
      {selected && (
        <div className="form-summary">
          <strong>{foodName(selected)}</strong>
          <p>
            {t('diary.per100Calories', {
              value: number(selected.per100g.calories),
            })}
          </p>
        </div>
      )}
      <div className="segmented" role="group" aria-label={t('diary.available')}>
        {filters.map((option) => (
          <button
            type="button"
            key={option}
            className="action action-secondary"
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
          >
            {t(`diary.${option}`)}
          </button>
        ))}
      </div>
      {filter === 'search' && (
        <label className="form-field">
          <span>{t('diary.searchName')}</span>
          <span className="search-field">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </span>
        </label>
      )}
      {result.kind === 'loading' && <Skeleton />}
      {result.kind === 'error' && <StorageError retry={retry} />}
      {result.kind === 'ready' && matching.length === 0 && (
        <p className="field-hint">
          {t(
            filter === 'search'
              ? 'diary.noResults'
              : filter === 'recent'
                ? 'diary.emptyRecent'
                : 'diary.emptyFavorites',
          )}
        </p>
      )}
      {result.kind === 'ready' && matching.length > 0 && (
        <ul className="food-results" aria-label={t(`diary.${filter}`)}>
          {(filter === 'recent' ? matching.slice(0, 10) : matching).map(
            (food) => (
              <li key={food.id} className="food-choice">
                <button
                  type="button"
                  className="food-option"
                  aria-pressed={selected?.id === food.id}
                  onClick={() => onPick(food)}
                >
                  <strong>{foodName(food)}</strong>
                  <span>
                    {t('diary.per100Calories', {
                      value: number(food.per100g.calories),
                    })}{' '}
                    ·{' '}
                    {t(
                      food.source === 'usda'
                        ? 'diary.usda'
                        : 'diary.customLabel',
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-pressed={Boolean(food.favorite)}
                  aria-label={t(
                    food.favorite
                      ? 'diary.favoriteRemove'
                      : 'diary.favoriteAdd',
                    { name: foodName(food) },
                  )}
                  disabled={pendingFood !== ''}
                  onClick={() => void toggleFavorite(food)}
                >
                  <Star
                    size={20}
                    fill={food.favorite ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      {failed && (
        <p className="form-error" role="alert">
          {t('errors.favorite')}
        </p>
      )}
    </>
  )
}
