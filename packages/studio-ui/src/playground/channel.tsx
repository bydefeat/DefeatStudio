import {
  type ColorPickerProps,
  type DiscordComponent,
  Messages,
  type Modal,
  type ModalValues,
  PALETTE,
  PreviewProvider,
  type Reply,
  type World,
} from "@bydefeat/defeat.preview"
import { Braces, Copy, CornerDownLeft, Hash, RotateCcw, SendHorizontal, Zap } from "lucide-react"
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { ColorPopover, type MenuItem, normalizeHex, Select, toast, useContextMenu } from "../components/ui"
import { EventMenu } from "./events"

const colorPicker = ({ anchor, value, onChange, onClose, required }: ColorPickerProps) => (
  <ColorPopover
    open
    onClose={onClose}
    anchor={anchor}
    value={value === null ? undefined : normalizeHex(value.toString(16).padStart(6, "0"))}
    onChange={(hex) => onChange(hex ? Number.parseInt(hex.slice(1), 16) : null)}
    clearable={!required}
  />
)

export type Turn =
  | {
      id: number
      kind: "turn"
      user: string
      input?: string
      event?: string
      replies: Reply[]
      error?: ReactNode
      done?: boolean
    }
  | { id: number; kind: "note"; text: ReactNode; tone?: "danger" }

export interface ChannelActions {
  send: (text: string) => void
  click: (component: DiscordComponent) => void
  pick: (component: DiscordComponent, values: string[]) => void
  submit: (modal: Modal, values: ModalValues) => void
  fire: (name: string, data?: unknown) => void
  reset: () => void
}

interface ChannelProps extends ChannelActions {
  world?: World
  turns: Turn[]
  user: string
  setUser: (user: string) => void
  busy: boolean
  disabled?: ReactNode
  hint?: string
  history: string[]
  draft?: { id: number; text: string }
}

const actor = (world: World, name: string) => world.users.find((u) => u.name === name) ?? world.author

const copy = (label: string, text: string) => () =>
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(`${label} copied`))
    .catch(() => {})

function TurnView({ turn, world, actions }: { turn: Turn; world: World; actions: ChannelActions }) {
  const menu = useContextMenu((): MenuItem[] => {
    if (turn.kind === "note") return []
    const text = turn.replies
      .map((r) => (typeof r === "string" ? r : ((r as { content?: string }).content ?? "")))
      .filter(Boolean)
      .join("\n\n")
    const input = turn.input
    return [
      ...(input !== undefined
        ? [
            { key: "again", label: "Send again", icon: SendHorizontal, onSelect: () => actions.send(input) },
            { key: "input", label: "Copy message", icon: Copy, onSelect: copy("Message", input) },
          ]
        : []),
      { key: "text", label: "Copy reply text", icon: Copy, disabled: !text, onSelect: copy("Reply text", text) },
      {
        key: "json",
        label: "Copy reply JSON",
        icon: Braces,
        disabled: !turn.replies.length,
        onSelect: copy("Reply JSON", JSON.stringify(turn.replies, null, 2)),
      },
    ]
  })
  if (turn.kind === "note")
    return (
      <div
        className={`flex items-center gap-3 px-4 py-2 text-xs ${turn.tone === "danger" ? "text-[#da373c]" : "text-(--dc-muted)"}`}
      >
        <span className="h-px flex-1 bg-(--dc-border)" />
        <span className="max-w-[80%] text-center">{turn.text}</span>
        <span className="h-px flex-1 bg-(--dc-border)" />
      </div>
    )
  const author = actor(world, turn.user)
  return (
    <article data-turn={turn.id} onContextMenu={menu}>
      {turn.event && (
        <div className="flex items-center gap-2 pt-3 pr-4 pl-[72px] text-sm text-(--dc-muted)">
          <Zap className="size-4 text-[#f0b232]" />
          <span className="font-medium text-(--dc-header)">{turn.event}</span>
          event fired
        </div>
      )}
      {(turn.input !== undefined || turn.replies.length > 0) && (
        <PreviewProvider world={{ ...world, author }} colorPicker={colorPicker}>
          <Messages
            replies={turn.replies}
            input={turn.input}
            onClick={(c) => actions.click(c)}
            onSelect={(c, values) => actions.pick(c, values)}
            onSubmitModal={(m, values) => actions.submit(m, values)}
          />
        </PreviewProvider>
      )}
      {turn.done && !turn.replies.length && !turn.error && (
        <div className={`pr-4 pb-3 pl-[72px] text-sm text-(--dc-muted) italic ${turn.event ? "pt-1" : "-mt-2"}`}>
          No reply
        </div>
      )}
      {turn.error && (
        <div className="-mt-2 mr-4 mb-3 ml-[72px] rounded-md border border-[#da373c]/30 bg-[#da373c]/8 px-3 py-2 text-sm text-[#da373c] dark:text-[#f57d7f]">
          {turn.error}
        </div>
      )}
    </article>
  )
}

export const Channel = memo(function Channel(props: ChannelProps) {
  const { world, turns, user, setUser, busy, disabled, hint, history, draft } = props
  const [text, setText] = useState("")
  const [recall, setRecall] = useState(-1)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const channel = useMemo(
    () => world?.channels.find((c) => c.name === "general") ?? world?.channels.find((c) => c.type === 0),
    [world],
  )
  useEffect(() => {
    if (!draft) return
    setText(draft.text)
    setRecall(-1)
    input.current?.focus()
  }, [draft])
  useEffect(() => {
    const el = scroller.current
    if (el && turns.length) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" })
  }, [turns])

  const send = () => {
    const value = text.trim()
    if (!value || busy || disabled) return
    props.send(value)
    setText("")
    setRecall(-1)
  }

  return (
    <div className={`${PALETTE} flex h-full min-h-0 flex-col bg-(--dc-bg) text-(--dc-text)`}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-(--dc-border) px-4 shadow-[0_1px_0_rgb(0_0_0/0.04)]">
        <Hash className="size-5 text-(--dc-muted)" />
        <span className="shrink-0 font-semibold text-(--dc-header)">{channel?.name ?? "general"}</span>
        {world && (
          <span className="truncate border-l border-(--dc-border) pl-2 text-xs text-(--dc-muted)">
            {world.guild.name}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap">
          {world && (
            <div className="flex h-7 items-center gap-1 rounded-md pl-1.5 text-xs text-(--dc-muted) hover:bg-(--dc-chip)">
              Acting as
              <Select
                bare
                aria-label="Acting user"
                value={user}
                onChange={setUser}
                align="end"
                options={world.users.map((u) => ({
                  value: u.name,
                  label: u.displayName ?? u.name,
                  description: u.displayName ? u.name : undefined,
                }))}
                className="font-medium text-(--dc-header)"
              />
            </div>
          )}
          <EventMenu onFire={props.fire} disabled={!!disabled || busy} />
          <button
            type="button"
            onClick={props.reset}
            disabled={!!disabled || busy}
            data-tip="Clear the channel and start a fresh session with the same commands"
            className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-(--dc-muted) hover:bg-(--dc-chip) hover:text-(--dc-header) disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" />
            Reset
          </button>
        </div>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
        {disabled ? (
          <div className="grid h-full place-items-center p-8">{disabled}</div>
        ) : turns.length ? (
          <div className="flex min-h-full flex-col justify-end pb-2">
            {turns.map((t) =>
              t.kind === "turn" && !world ? null : (
                <TurnView key={t.id} turn={t} world={world as World} actions={props} />
              ),
            )}
          </div>
        ) : (
          <div className="flex h-full flex-col justify-end px-4 pb-6">
            <div className="grid size-16 place-items-center rounded-full bg-(--dc-chip)">
              <Hash className="size-9 text-(--dc-header)" />
            </div>
            <h2 className="mt-3 text-[28px] leading-tight font-bold text-(--dc-header)">
              Welcome to #{channel?.name ?? "general"}
            </h2>
            <p className="mt-1 max-w-md text-(--dc-muted)">
              {hint ?? "Send a message to run your command."} Buttons, menus and forms in the bot's replies work like in
              Discord.
            </p>
          </div>
        )}
      </div>
      <div className="shrink-0 px-4 pb-5">
        <div className="flex items-end gap-2 rounded-lg bg-(--dc-input) px-4 py-2.5 focus-within:ring-2 focus-within:ring-[#5865f2]/40">
          <textarea
            ref={input}
            rows={1}
            value={text}
            disabled={!!disabled}
            onChange={(e) => {
              setText(e.target.value)
              setRecall(-1)
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                e.preventDefault()
                send()
              } else if (e.key === "ArrowUp" && (!text || recall >= 0) && history.length) {
                e.preventDefault()
                const next = Math.min(recall + 1, history.length - 1)
                setRecall(next)
                setText(history[history.length - 1 - next] ?? "")
              } else if (e.key === "ArrowDown" && recall >= 0) {
                e.preventDefault()
                const next = recall - 1
                setRecall(next)
                setText(next < 0 ? "" : (history[history.length - 1 - next] ?? ""))
              }
            }}
            placeholder={`Message #${channel?.name ?? "general"}, or /command`}
            aria-label="Message"
            className="max-h-40 min-h-6 flex-1 resize-none bg-transparent leading-6 text-(--dc-header) outline-none placeholder:text-(--dc-muted) field-sizing-content disabled:cursor-not-allowed"
          />
          <button
            type="button"
            onClick={send}
            disabled={!text.trim() || busy || !!disabled}
            aria-label="Send"
            className="grid size-6 shrink-0 place-items-center rounded text-(--dc-muted) hover:text-(--dc-header) disabled:opacity-30"
          >
            <CornerDownLeft className="size-4" />
          </button>
        </div>
        <div className="mt-1.5 flex h-4 items-center gap-3 px-1 text-[11px] text-(--dc-muted)">
          {busy ? (
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 animate-pulse rounded-full bg-[#5865f2]" />
              {world?.bot.name ?? "The bot"} is working
            </span>
          ) : (
            <>
              <span>Enter sends, Shift+Enter adds a line</span>
              <span className="ml-auto">Ctrl+Enter repeats the last action</span>
            </>
          )}
        </div>
      </div>
    </div>
  )
})
