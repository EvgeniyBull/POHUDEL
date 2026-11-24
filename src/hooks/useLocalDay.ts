import { useEffect, useState } from 'react'

export function useLocalDay() {
  const [day, setDay] = useState(() => new Date())
  useEffect(() => {
    const nextDay = new Date(day)
    nextDay.setHours(24, 0, 0, 0)
    const refresh = () => {
      const now = new Date()
      setDay((previous) =>
        now.toDateString() === previous.toDateString() ? previous : now,
      )
    }
    const timer = window.setTimeout(
      refresh,
      Math.max(0, nextDay.getTime() - Date.now()),
    )
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [day])
  return day
}
