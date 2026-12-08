import { useCallback, useState } from 'react'

export function useLocalStorage<T>(key: string, initialValue: T | (() => T)) {
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = localStorage.getItem(key)
      if (item !== null) return JSON.parse(item) as T
    } catch { /* fall through to the default */ }
    return typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue
  })

  const setValue = useCallback((value: T | ((val: T) => T)) => {
    setStoredValue(prev => {
      const next = typeof value === 'function' ? (value as (val: T) => T)(prev) : value
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch (err) {
        // Most likely over the storage quota: keep working in memory
        console.error(err)
      }
      return next
    })
  }, [key])

  return [storedValue, setValue] as const
}
