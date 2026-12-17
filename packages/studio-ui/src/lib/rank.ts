export type Ranked = { label: string; keywords?: string }

export const score = (text: string, query: string) => {
  const t = text.toLowerCase()
  if (!query) return 1
  if (t.startsWith(query)) return 4
  if (t.split(/[\s/._-]+/).some((w) => w.startsWith(query))) return 3
  if (t.includes(query)) return 2
  let i = 0
  for (const ch of t) if (ch === query[i]) i++
  return i === query.length ? 1 : 0
}

export const rank = <T extends Ranked>(commands: T[], raw: string): T[] => {
  const query = raw.trim().toLowerCase()
  if (!query) return commands
  return commands
    .map((c, i) => ({ c, i, s: Math.max(score(c.label, query), score(c.keywords ?? "", query) - 1) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.c)
}
