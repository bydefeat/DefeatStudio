import type {
  Component,
  Embed,
  FlowDoc,
  FlowEdge,
  FlowNode,
  MessagePayload,
  ModalPayload,
  Trigger,
} from "@bydefeat/defeat.studio/core"
import { layout } from "./layout"

type Body = FlowNode extends infer N ? (N extends FlowNode ? Omit<N, "id" | "position"> : never) : never
type Spec = { id?: string; body: Body; out?: Record<string, Spec[]> }

export interface Template {
  id: string
  title: string
  description: string
  hint: string
  flows: FlowDoc[]
}

const call = (fn: string, ...args: string[]): Spec => ({ body: { type: "call", data: { fn, args } } })
const code = (c: string): Spec => ({ body: { type: "code", data: { code: c } } })
const named = (id: string, spec: Spec): Spec => ({ ...spec, id })
const send = (message: MessagePayload, extra: { send?: "channel" | "interaction"; channel?: string } = {}): Spec => ({
  body: { type: "message", data: { doc: { version: 1, kind: "message", name: "message", message }, ...extra } },
})
const modal = (m: ModalPayload): Spec => ({
  body: { type: "message", data: { doc: { version: 1, kind: "modal", name: m.custom_id, modal: m } } },
})
const when = (conditions: string[], branches: Spec[][], otherwise?: Spec[]): Spec => ({
  body: { type: "if", data: { conditions, ...(otherwise ? { else: true } : {}) } },
  out: {
    ...Object.fromEntries(branches.map((b, i) => [`branch:${i}`, b])),
    ...(otherwise ? { else: otherwise } : {}),
  },
})
const choose = (value: string, cases: Record<string, Spec[]>, fallback?: Spec[]): Spec => ({
  body: { type: "switch", data: { value, cases: Object.keys(cases), ...(fallback ? { default: true } : {}) } },
  out: {
    ...Object.fromEntries(Object.values(cases).map((b, i) => [`case:${i}`, b])),
    ...(fallback ? { default: fallback } : {}),
  },
})
const repeat = (times: string, body: Spec[], variable?: string): Spec => ({
  body: { type: "loop", data: { times, ...(variable ? { variable, ascending: true } : {}) } },
  out: { body },
})

const row = (...components: Component[]): Component => ({ type: 1, components })
const button = (custom_id: string, label: string, style = 1, emoji?: string): Component => ({
  type: 2,
  custom_id,
  label,
  style,
  ...(emoji ? { emoji: { name: emoji } } : {}),
})
const embed = (e: Embed): Embed => ({ color: 0x5865f2, ...e })

export function build(name: string, trigger: Trigger, chain: Spec[]): FlowDoc {
  const nodes: FlowNode[] = [{ id: "trigger", type: "trigger", position: { x: 0, y: 0 } }]
  const edges: FlowEdge[] = []
  let n = 0
  const add = (specs: Spec[], from: string, port: string) => {
    let prev = from
    let out = port
    for (const s of specs) {
      const id = s.id ?? `n${++n}`
      nodes.push({ ...s.body, id, position: { x: 0, y: 0 } } as FlowNode)
      edges.push({ from: prev, port: out, to: id })
      for (const [p, sub] of Object.entries(s.out ?? {})) add(sub, id, p)
      prev = id
      out = "next"
    }
  }
  add(chain, "trigger", "next")
  return layout({ version: 1, name, trigger, nodes, edges })
}

const MEMBER = "$roleID[$guildID;Member]"
const XP = "$getUserVar[xp;$authorID;0]"
const COINS = "$getUserVar[coins;$authorID;250]"

export const TEMPLATES: Template[] = [
  {
    id: "welcome",
    title: "Welcome",
    description: "Greets every new member with an embed in the system channel.",
    hint: "Fire the guildMemberAdd event in the Playground.",
    flows: [
      build("welcome", { kind: "event", event: "guildMemberAdd" }, [
        send(
          {
            content: "Welcome <@$authorID>!",
            embeds: [
              embed({
                title: "Welcome to $guildName",
                description: "Glad to have you here, **$username**. You are member number $guildMemberCount.",
                thumbnail: { url: "$userAvatar[$authorID]" },
                footer: { text: "Read the rules and say hi" },
              }),
            ],
          },
          { channel: "$guildSystemChannelID" },
        ),
      ]),
    ],
  },
  {
    id: "ticket",
    title: "Support ticket",
    description: "A panel button opens a form, and the answer creates a private ticket channel.",
    hint: "Type !ticket, click Open a ticket, then fill in the form.",
    flows: [
      build("ticket-panel", { kind: "prefix", name: "ticket" }, [
        send({
          embeds: [embed({ title: "Need help?", description: "Open a ticket and the staff will get back to you." })],
          components: [row(button("ticket-open", "Open a ticket", 1, "🎫"))],
        }),
      ]),
      build("ticket-open", { kind: "component", customId: "ticket-open" }, [
        modal({
          custom_id: "ticket-form",
          title: "Open a ticket",
          components: [
            {
              type: 18,
              label: "What do you need help with?",
              component: { type: 4, custom_id: "topic", style: 2, required: true, max_length: 500 },
            },
          ],
        }),
      ]),
      build("ticket-form", { kind: "component", customId: "ticket-form" }, [
        named("channel", call("$createChannel", "$guildID", "ticket-$username", "GuildText", "$input[topic]")),
        call("$sendMessage", "$get[channel]", "<@$authorID> opened this ticket: $input[topic]"),
        send({ content: "Your ticket is open: <#$get[channel]>", flags: 64 }),
      ]),
    ],
  },
  {
    id: "leveling",
    title: "Leveling",
    description: "Every message earns XP, every 100 XP is a level, and !rank shows your progress.",
    hint: "Send a few messages, then type !rank.",
    flows: [
      build("level-xp", { kind: "event", event: "messageCreate" }, [
        when(
          ["$authorIsBot == false"],
          [
            [
              call("$setUserVar", "xp", `$math[${XP} + 10]`, "$authorID"),
              when(
                [`$math[${XP} % 100] == 0`],
                [[send({ content: `🎉 <@$authorID> reached level **$math[${XP} / 100]**!` })]],
              ),
            ],
          ],
        ),
      ]),
      build("rank", { kind: "prefix", name: "rank", aliases: ["level"] }, [
        send({
          embeds: [
            embed({
              author: { name: "$username", icon_url: "$userAvatar[$authorID]" },
              title: `Level $floor[$math[${XP} / 100]]`,
              description: `**${XP}** XP, $math[100 - ${XP} % 100] XP to the next level.`,
            }),
          ],
        }),
      ]),
    ],
  },
  {
    id: "shop",
    title: "Shop",
    description: "/shop lists items in a select menu and buying one spends coins.",
    hint: "Run /shop, then pick an item.",
    flows: [
      build("shop", { kind: "slash", name: "shop", description: "Browse the shop" }, [
        send({
          embeds: [
            embed({
              title: "Shop",
              description: `You have **${COINS}** coins.`,
              fields: [
                { name: "🗡️ Sword", value: "100 coins", inline: true },
                { name: "🛡️ Shield", value: "80 coins", inline: true },
                { name: "🧪 Potion", value: "20 coins", inline: true },
              ],
            }),
          ],
          components: [
            row({
              type: 3,
              custom_id: "shop-buy",
              placeholder: "Pick an item to buy",
              options: [
                { label: "Sword", value: "sword", description: "100 coins", emoji: { name: "🗡️" } },
                { label: "Shield", value: "shield", description: "80 coins", emoji: { name: "🛡️" } },
                { label: "Potion", value: "potion", description: "20 coins", emoji: { name: "🧪" } },
              ],
            }),
          ],
        }),
      ]),
      build("shop-buy", { kind: "component", customId: "shop-buy" }, [
        named("item", call("$selectMenuValues", "0")),
        choose("$get[item]", {
          sword: [call("$let", "price", "100")],
          shield: [call("$let", "price", "80")],
          potion: [call("$let", "price", "20")],
        }),
        when(
          [`${COINS} >= $get[price]`],
          [
            [
              call("$setUserVar", "coins", `$math[${COINS} - $get[price]]`, "$authorID"),
              send({ content: `You bought a **$get[item]** for $get[price] coins. ${COINS} coins left.`, flags: 64 }),
            ],
          ],
          [send({ content: `You need $get[price] coins for that, you have ${COINS}.`, flags: 64 })],
        ),
      ]),
    ],
  },
  {
    id: "poll",
    title: "Poll",
    description: "!poll <question> posts a native Discord poll with yes and no answers.",
    hint: "Type !poll Pizza tonight?",
    flows: [
      build("poll", { kind: "prefix", name: "poll" }, [
        code('$onlyIf[$message != "";Usage: `!poll <question>`]'),
        call("$poll", "$message", "24h"),
        call("$pollAnswer", "Yes", "👍"),
        call("$pollAnswer", "No", "👎"),
        send({ content: "📊 Poll by **$username**" }),
      ]),
    ],
  },
  {
    id: "verification",
    title: "Verification",
    description: "A Verify button gives the Member role, once.",
    hint: "Type !verify-setup, then click Verify as dana.",
    flows: [
      build("verify-panel", { kind: "prefix", name: "verify-setup" }, [
        send({
          embeds: [embed({ title: "Verify yourself", description: "Click the button to get access to the server." })],
          components: [row(button("verify", "Verify", 3, "✅"))],
        }),
      ]),
      build("verify", { kind: "component", customId: "verify" }, [
        when(
          [`$hasAnyRole[$guildID;$authorID;${MEMBER}] == true`],
          [[send({ content: "You are already verified.", flags: 64 })]],
          [
            call("$memberAddRoles", "$guildID", "$authorID", MEMBER),
            send({ content: "You are verified, welcome in!", flags: 64 }),
          ],
        ),
      ]),
    ],
  },
  {
    id: "moderation",
    title: "Moderation",
    description: "/kick removes a member, only for people with the Kick Members permission.",
    hint: "Run /kick user:@charlie reason:spam, then try it as bob.",
    flows: [
      build(
        "kick",
        {
          kind: "slash",
          name: "kick",
          description: "Kick a member",
          options: [
            { type: 6, name: "user", description: "Who to kick", required: true },
            { type: 3, name: "reason", description: "Why" },
          ],
        },
        [
          when(
            ["$hasPerms[$guildID;$authorID;KickMembers] == false", "$option[user] == $authorID"],
            [
              [send({ content: "You need the Kick Members permission.", flags: 64 })],
              [send({ content: "You cannot kick yourself.", flags: 64 })],
            ],
            [
              call("$kick", "$guildID", "$option[user]", "$option[reason]"),
              send({
                embeds: [
                  embed({
                    color: 0xed4245,
                    title: "Member kicked",
                    description: "<@$option[user]> was kicked by <@$authorID>.",
                    fields: [{ name: "Reason", value: "$option[reason]" }],
                  }),
                ],
              }),
            ],
          ),
        ],
      ),
    ],
  },
  {
    id: "reaction-roles",
    title: "Reaction roles",
    description: "A panel with reactions, and reacting with ✅ gives the Member role.",
    hint: "Type !reaction-roles, then fire messageReactionAdd.",
    flows: [
      build("reaction-roles", { kind: "prefix", name: "reaction-roles" }, [
        call("$title", "Pick your roles"),
        call("$description", "✅ Member\n🎮 Gamer"),
        named("panel", call("$sendMessage", "$channelID", "", "true")),
        call("$addMessageReactions", "$channelID", "$get[panel]", "✅", "🎮"),
      ]),
      build("reaction-add", { kind: "event", event: "messageReactionAdd" }, [
        choose("$reactionEmoji", {
          "✅": [
            call("$memberAddRoles", "$guildID", "$reactionAuthorID", MEMBER),
            send({ content: "<@$reactionAuthorID> now has the Member role." }),
          ],
          "🎮": [send({ content: "<@$reactionAuthorID> picked Gamer." })],
        }),
      ]),
    ],
  },
  {
    id: "giveaway",
    title: "Giveaway",
    description: "!giveaway <prize> opens entries with a button, !gend counts down and draws a winner.",
    hint: "Type !giveaway Nitro, click Enter, then type !gend.",
    flows: [
      build("giveaway", { kind: "prefix", name: "giveaway" }, [
        call("$setGuildVar", "entrants", ","),
        call("$setGuildVar", "prize", "$message"),
        send({
          embeds: [embed({ color: 0xfee75c, title: "🎉 Giveaway: $message", description: "Click Enter to join." })],
          components: [row(button("giveaway-enter", "Enter", 1, "🎉"))],
        }),
      ]),
      build("giveaway-enter", { kind: "component", customId: "giveaway-enter" }, [
        when(
          ["$checkContains[$getGuildVar[entrants];$authorID] == true"],
          [[send({ content: "You already entered.", flags: 64 })]],
          [
            call("$setGuildVar", "entrants", "$getGuildVar[entrants]$authorID,"),
            send({ content: "You are in! Good luck.", flags: 64 }),
          ],
        ),
      ]),
      build("giveaway-end", { kind: "prefix", name: "gend" }, [
        repeat("3", [call("$sendMessage", "$channelID", "Drawing in $math[4 - $get[i]]…"), call("$wait", "1s")], "i"),
        call("$arrayLoad", "entrants", ",", "$getGuildVar[entrants]"),
        call("$arrayFilter", "entrants", "id", '$get[id] != ""', "entrants"),
        when(
          ["$arrayLength[entrants] > 0"],
          [[send({ content: "🎉 <@$arrayRandomValue[entrants]> won **$getGuildVar[prize]**!" })]],
          [send({ content: "Nobody entered the giveaway." })],
        ),
      ]),
    ],
  },
  {
    id: "suggestion",
    title: "Suggestions",
    description: "!suggest <idea> reposts the idea as an embed with vote reactions.",
    hint: "Type !suggest Add a music channel",
    flows: [
      build("suggest", { kind: "prefix", name: "suggest" }, [
        when(['$message == ""'], [[send({ content: "Usage: `!suggest <idea>`" }), call("$stop")]]),
        call("$author", "$username", "$userAvatar[$authorID]"),
        call("$title", "New suggestion"),
        call("$description", "$message"),
        call("$color", "#5865F2"),
        call("$footer", "Vote with the reactions below"),
        named("post", call("$sendMessage", "$channelID", "", "true")),
        call("$addMessageReactions", "$channelID", "$get[post]", "👍", "👎"),
      ]),
    ],
  },
]

export const BLANK_TRIGGERS: Record<Trigger["kind"], Trigger> = {
  prefix: { kind: "prefix", name: "hello" },
  slash: { kind: "slash", name: "hello", description: "Say hello" },
  context: { kind: "context", target: "user", name: "Say hello" },
  component: { kind: "component", customId: "hello-button" },
  event: { kind: "event", event: "guildMemberAdd" },
  extension: { kind: "extension", event: "" },
}

export const blankFlow = (name: string, trigger: Trigger): FlowDoc =>
  build(name, trigger, [send({ content: "Hello <@$authorID>!" })])
