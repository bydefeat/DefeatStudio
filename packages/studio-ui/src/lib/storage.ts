export const load = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {}
}

export const loadChoice = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  const value = load(key)
  return allowed.includes(value as T) ? (value as T) : fallback
}
