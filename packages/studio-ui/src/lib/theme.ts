import { useEffect, useState } from "react"

const initial = () =>
  (localStorage.getItem("theme") as "light" | "dark" | null) ??
  (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")

export const useTheme = () => {
  const [theme, setTheme] = useState(initial)
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark")
    localStorage.setItem("theme", theme)
  }, [theme])
  return [theme, () => setTheme(theme === "dark" ? "light" : "dark")] as const
}
