import { cloneElement, isValidElement, type ReactElement, type ReactNode, useState } from "react"
import { channelName, hex, role, usePreview, userName } from "./context"
import type { Emoji as EmojiData } from "./types"

export const LINK = "text-(--dc-link) hover:underline"
const PILL = "rounded-[3px] bg-(--dc-mention-bg) px-0.5 font-medium text-(--dc-mention)"
const CODE = "rounded-[4px] bg-(--dc-code) p-[0.2em] text-[0.85em] leading-[1.125rem]"

const FORMATS: Record<string, Intl.DateTimeFormatOptions> = {
  t: { timeStyle: "short" },
  T: { timeStyle: "medium" },
  d: { dateStyle: "short" },
  D: { dateStyle: "long" },
  f: { dateStyle: "long", timeStyle: "short" },
  F: { dateStyle: "full", timeStyle: "short" },
  s: { dateStyle: "short", timeStyle: "short" },
  S: { dateStyle: "short", timeStyle: "medium" },
}
const UNITS = [
  ["year", 31536000],
  ["month", 2592000],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
] as const

export function formatTime(date: Date, style = "f", timeZone?: string) {
  if (style !== "R") return date.toLocaleString("en-US", { ...FORMATS[style], timeZone })
  const diff = (date.getTime() - Date.now()) / 1000
  const [unit, size] = UNITS.find(([, s]) => Math.abs(diff) >= s) ?? UNITS[5]
  return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(Math.round(diff / size), unit)
}

function Time({ at, style }: { at: number; style?: string }) {
  const { timeZone } = usePreview()
  return (
    <span suppressHydrationWarning className="rounded-[3px] bg-(--dc-chip) px-0.5">
      {formatTime(new Date(at), style, timeZone)}
    </span>
  )
}

export function Emoji({ emoji: { id, name, animated } }: { emoji: EmojiData }) {
  const [broken, setBroken] = useState(false)
  if (!id) return <span>{name}</span>
  if (broken || !/^\d{17,20}$/.test(id) || /0{6}/.test(id)) return <span>:{name}:</span>
  return (
    <img
      src={`https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "webp"}?size=48`}
      alt={`:${name}:`}
      onError={() => setBroken(true)}
      className="inline-block size-[1.375em] object-contain align-[-0.3em]"
    />
  )
}

function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false)
  if (shown) return <span className="rounded-[4px] bg-(--dc-spoiler-open)">{children}</span>
  return (
    <button
      type="button"
      aria-label="Spoiler"
      data-spoiler
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setShown(true)
      }}
      className="inline cursor-pointer rounded-[4px] border-0 bg-(--dc-spoiler) p-0 text-left [font:inherit] align-baseline outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-[#5865f2]"
    >
      <span aria-hidden className="pointer-events-none opacity-0">
        {children}
      </span>
    </button>
  )
}

function Mention({ kind, id }: { kind: "user" | "role" | "channel"; id: string }) {
  const { world } = usePreview()
  if (kind === "user") return <span className={PILL}>@{userName(world, id)}</span>
  if (kind === "channel") return <span className={PILL}>#{channelName(world, id)}</span>
  const r = role(world, id)
  const c = hex(r?.color)
  return (
    <span className={PILL} style={c ? { color: c, backgroundColor: `${c}1a` } : undefined}>
      @{r?.name ?? "deleted-role"}
    </span>
  )
}

type Rule = [RegExp, (m: RegExpExecArray, key: number) => ReactNode]
const RULES: Rule[] = [
  [/^\\([^\w\s])/, (m) => m[1]],
  [
    /^(`+)([\s\S]*?[^`])\1(?!`)/,
    (m, k) => (
      <code key={k} className={CODE}>
        {m[2]?.trim()}
      </code>
    ),
  ],
  [/^\|\|([\s\S]+?)\|\|/, (m, k) => <Spoiler key={k}>{inline(m[1] ?? "")}</Spoiler>],
  [
    /^\*\*([\s\S]+?)\*\*(?!\*)/,
    (m, k) => (
      <strong key={k} className="font-semibold">
        {inline(m[1] ?? "")}
      </strong>
    ),
  ],
  [
    /^__([\s\S]+?)__(?!_)/,
    (m, k) => (
      <u key={k} className="underline">
        {inline(m[1] ?? "")}
      </u>
    ),
  ],
  [/^\*(?=\S)([\s\S]*?\S)\*(?!\*)/, (m, k) => <em key={k}>{inline(m[1] ?? "")}</em>],
  [/^_(?=\S)([\s\S]*?\S)_(?!\w)/, (m, k) => <em key={k}>{inline(m[1] ?? "")}</em>],
  [/^~~([\s\S]+?)~~/, (m, k) => <s key={k}>{inline(m[1] ?? "")}</s>],
  [
    /^\[([^\]\n]+)\]\(<?(https?:\/\/[^\s>)]+)>?\)/,
    (m, k) => (
      <a key={k} href={m[2]} target="_blank" rel="noreferrer" className={LINK}>
        {inline(m[1] ?? "")}
      </a>
    ),
  ],
  [
    /^<?(https?:\/\/[^\s<>]*[^\s<>.,:;"')\]])>?/,
    (m, k) => (
      <a key={k} href={m[1]} target="_blank" rel="noreferrer" className={LINK}>
        {m[1]}
      </a>
    ),
  ],
  [/^<@!?(\d+)>/, (m, k) => <Mention key={k} kind="user" id={m[1] ?? ""} />],
  [/^<@&(\d+)>/, (m, k) => <Mention key={k} kind="role" id={m[1] ?? ""} />],
  [/^<#(\d+)>/, (m, k) => <Mention key={k} kind="channel" id={m[1] ?? ""} />],
  [
    /^<\/([^:>]+):\d+>/,
    (m, k) => (
      <span key={k} className={PILL}>
        /{m[1]}
      </span>
    ),
  ],
  [/^<(a?):(\w+):(\d+)>/, (m, k) => <Emoji key={k} emoji={{ id: m[3], name: m[2], animated: !!m[1] }} />],
  [/^<t:(-?\d+)(?::([tTdDfFRsS]))?>/, (m, k) => <Time key={k} at={Number(m[1]) * 1000} style={m[2]} />],
  [
    /^@(everyone|here)\b/,
    (m, k) => (
      <span key={k} className={PILL}>
        {m[0]}
      </span>
    ),
  ],
]

export function inline(s: string) {
  const out: ReactNode[] = []
  let text = ""
  for (let i = 0; i < s.length; ) {
    const rest = s.slice(i)
    const hit = RULES.map(([re, render]) => [re.exec(rest), render] as const).find(([m]) => m)
    if (hit?.[0]) {
      if (text) out.push(text)
      text = ""
      out.push(hit[1](hit[0], out.length))
      i += hit[0][0].length
      continue
    }
    const word = /^[^\W_]+(?:_+[^\W_]+)*|^[\s\S]/.exec(rest)?.[0] ?? ""
    text += word
    i += word.length
  }
  if (text) out.push(text)
  return out
}

const line = (s: string) => s.replace(/\n$/, "")
const SIZES = ["text-2xl", "text-xl", "text-base"]
const quote = (m: RegExpExecArray, k: number) => (
  <div key={k} className="flex">
    <div className="w-1 shrink-0 rounded-[4px] bg-(--dc-quote)" />
    <div className="max-w-[90%] min-w-0 pr-2 pl-3">{blocks(m[1] ?? line(m[0]).replace(/^> ?/gm, ""))}</div>
  </div>
)

const BLOCKS: Rule[] = [
  [
    /^```(?:[\w+-]*\n)?([\s\S]*?)\n?```[^\S\n]*(?:\n|$)/,
    (m, k) => (
      <pre
        key={k}
        className="mt-1.5 max-w-[90%] overflow-x-auto rounded-[4px] border border-(--dc-code-border) bg-(--dc-code) p-[0.5em] text-sm leading-[1.125rem] whitespace-pre-wrap"
      >
        {m[1]}
      </pre>
    ),
  ],
  [/^>>> ([\s\S]*)/, quote],
  [/^(?:> [^\n]*(?:\n|$)|>(?:\n|$))+/, quote],
  [
    /^(#{1,3}) +([^\n]+)(?:\n|$)/,
    (m, k) => (
      <div
        key={k}
        className={`mt-4 mb-2 leading-[1.375em] font-bold text-(--dc-header) first:mt-2 [.dc-flat_&]:first:mt-0 ${SIZES[(m[1]?.length ?? 1) - 1]}`}
      >
        {inline(m[2] ?? "")}
      </div>
    ),
  ],
  [
    /^-# +([^\n]+)(?:\n|$)/,
    (m, k) => (
      <div key={k} className="text-[0.8125rem] leading-[1.375em] text-(--dc-muted)">
        {inline(m[1] ?? "")}
      </div>
    ),
  ],
  [
    /^(?:[^\S\n]*(?:[-*]|\d+\.) +[^\n]*(?:\n|$))+/,
    (m, k) => {
      const items = line(m[0]).split("\n")
      const start = /^\s*(\d+)\./.exec(items[0] ?? "")?.[1]
      const List = start ? "ol" : "ul"
      return (
        <List
          key={k}
          start={start ? Number(start) : undefined}
          className={`mt-1 ms-4 ${start ? "list-decimal" : "list-disc"}`}
        >
          {items.map((item, i) => {
            const depth = Math.floor((/^\s*/.exec(item)?.[0].length ?? 0) / 2)
            return (
              <li
                key={i}
                className="mb-1"
                style={
                  depth ? { marginInlineStart: `${depth}rem`, listStyleType: start ? undefined : "circle" } : undefined
                }
              >
                {inline(item.replace(/^\s*(?:[-*]|\d+\.) +/, ""))}
              </li>
            )
          })}
        </List>
      )
    },
  ],
  [
    /^[^\n]*(?:\n(?!```|>>> |> |>\n|#{1,3} |-# |[^\S\n]*(?:[-*]|\d+\.) )[^\n]*)*(?:\n|$)/,
    (m, k) => (
      <div key={k} className="whitespace-pre-wrap">
        {inline(line(m[0]))}
      </div>
    ),
  ],
]

function blocks(src: string): ReactNode[] {
  const out: ReactNode[] = []
  let rest = src
  while (rest) {
    for (const [re, render] of BLOCKS) {
      const m = re.exec(rest)
      if (!m) continue
      out.push(render(m, out.length))
      rest = rest.slice(m[0].length)
      break
    }
  }
  return out
}

export function Markdown({ text, after, className = "" }: { text: string; after?: ReactNode; className?: string }) {
  const out = blocks(text)
  const last = out.at(-1)
  if (
    after &&
    isValidElement<{ className?: string; children?: ReactNode }>(last) &&
    last.props.className === "whitespace-pre-wrap"
  )
    out[out.length - 1] = cloneElement(
      last as ReactElement<{ children?: ReactNode }>,
      undefined,
      last.props.children,
      " ",
      after,
    )
  else if (after) out.push(after)
  return <div className={`min-w-0 break-words ${className}`}>{out}</div>
}
