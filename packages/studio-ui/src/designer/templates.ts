import type { Component, DesignerDoc, MessagePayload, ModalPayload } from "@bydefeat/defeat.studio/core"
import { AVATAR, V2 } from "./model"

export type Template = {
  id: string
  name: string
  description: string
  variant: "Embed" | "Components V2" | "Modal"
  doc: DesignerDoc
}

const text = (content: string): Component => ({ type: 10, content })
const row = (...components: Component[]): Component => ({ type: 1, components })
const button = (label: string, custom_id: string, style = 1, emoji?: string): Component => ({
  type: 2,
  style,
  label,
  custom_id,
  ...(emoji ? { emoji: { name: emoji } } : {}),
})
const link = (label: string, url: string): Component => ({ type: 2, style: 5, label, url })
const divider = (spacing = 1): Component => ({ type: 14, divider: true, spacing })
const container = (accent: number, ...components: Component[]): Component => ({
  type: 17,
  accent_color: accent,
  components,
})
const section = (content: string, accessory: Component): Component => ({
  type: 9,
  components: [text(content)],
  accessory,
})
const thumb = (url: string): Component => ({ type: 11, media: { url } })

const WORLD = {
  $username: "wumpus",
  $guildName: "Defeat Lounge",
  $guildMemberCount: "1,284",
  $userAvatar: AVATAR,
  $guildIcon: "https://cdn.discordapp.com/embed/avatars/2.png",
}

const message = (id: string, message: MessagePayload, vars?: Record<string, string>): DesignerDoc => ({
  version: 1,
  kind: "message",
  name: id,
  ...(vars ? { vars } : {}),
  message,
})
const modal = (id: string, modal: ModalPayload): DesignerDoc => ({ version: 1, kind: "modal", name: id, modal })
const v2 = (...components: Component[]): MessagePayload => ({ flags: V2, components })

const RULES = [
  "**Be kind.** No harassment, hate speech or personal attacks.",
  "**Keep it safe for work.** No NSFW content outside marked channels.",
  "**No spam.** That includes self-promotion and unsolicited DMs.",
  "**Use the right channel.** Check the topic before you post.",
  "**Follow Discord's Terms of Service** and Community Guidelines.",
  "**Staff have the final word.** Ask in #support if something is unclear.",
]
const rules = RULES.map((r, i) => `${i + 1}. ${r}`).join("\n")

const TOPICS = [
  { label: "Billing", value: "billing", description: "Payments, refunds and invoices", emoji: { name: "💳" } },
  { label: "Bug report", value: "bug", description: "Something does not work as it should", emoji: { name: "🐛" } },
  { label: "Partnership", value: "partner", description: "Work with us", emoji: { name: "🤝" } },
  { label: "Other", value: "other", description: "Anything else", emoji: { name: "💬" } },
]

const RANKS = [
  ["🥇", "wumpus", "12,480"],
  ["🥈", "nelly", "10,925"],
  ["🥉", "clyde", "9,310"],
  ["4.", "phibi", "8,120"],
  ["5.", "brick", "7,744"],
]
const ranks = RANKS.map(([m, n, xp]) => `${m} **${n}** ${xp} XP`).join("\n")

const ITEMS = [
  { name: "Custom color", emoji: "🎨", price: 500, id: "color", about: "Pick any color for your name for 30 days." },
  { name: "VIP role", emoji: "💎", price: 2500, id: "vip", about: "Access to VIP channels and a shiny badge." },
  { name: "XP boost", emoji: "⚡", price: 800, id: "boost", about: "Earn double XP for the next 24 hours." },
]

const POLL = [
  ["🎮", "Minecraft"],
  ["🔫", "Valorant"],
  ["🧩", "Among Us"],
  ["🏎️", "Rocket League"],
]

export const TEMPLATES: Template[] = [
  {
    id: "welcome",
    name: "Welcome",
    description: "Greet new members with their avatar and member number.",
    variant: "Embed",
    doc: message(
      "welcome",
      {
        content: "Welcome <@$authorID>!",
        embeds: [
          {
            author: { name: "$guildName", icon_url: "$guildIcon" },
            title: "Welcome to $guildName!",
            description:
              "Hey **$username**, glad you made it. You are member **#$guildMemberCount**.\n\nRead the rules, pick your roles and say hi in general.",
            color: 0x5865f2,
            thumbnail: { url: "$userAvatar" },
            footer: { text: "We hope you brought pizza" },
          },
        ],
        components: [row(button("Pick roles", "welcome_roles", 1, "🎭"), button("Say hi", "welcome_hi", 2, "👋"))],
      },
      { ...WORLD, $authorID: "123456789012345678" },
    ),
  },
  {
    id: "welcome-v2",
    name: "Welcome",
    description: "A container with the member's avatar, a divider and quick actions.",
    variant: "Components V2",
    doc: message(
      "welcome-v2",
      v2(
        container(
          0x5865f2,
          section(
            "## Welcome to $guildName!\nHey **$username**, glad you made it. You are member **#$guildMemberCount**.",
            thumb("$userAvatar"),
          ),
          divider(),
          text("Read the rules, pick your roles and say hi in general."),
          row(button("Pick roles", "welcome_roles", 1, "🎭"), button("Say hi", "welcome_hi", 2, "👋")),
        ),
      ),
      WORLD,
    ),
  },
  {
    id: "rules",
    name: "Server rules",
    description: "A numbered rule list with an agree button.",
    variant: "Embed",
    doc: message("rules", {
      embeds: [
        {
          title: "Server rules",
          description: `${rules}\n\nBreaking a rule can get you muted, kicked or banned.`,
          color: 0xed4245,
          footer: { text: "Last updated by the staff team" },
        },
      ],
      components: [row(button("I agree", "rules_accept", 3, "✅"))],
    }),
  },
  {
    id: "rules-v2",
    name: "Server rules",
    description: "Rules in a container with an agree button beside the summary.",
    variant: "Components V2",
    doc: message(
      "rules-v2",
      v2(
        container(
          0xed4245,
          text("## Server rules"),
          divider(),
          text(rules),
          divider(2),
          section("By chatting here you agree to these rules.", button("I agree", "rules_accept", 3, "✅")),
        ),
      ),
    ),
  },
  {
    id: "ticket-panel",
    name: "Ticket panel",
    description: "Members pick a topic and open a private support ticket.",
    variant: "Embed",
    doc: message("ticket-panel", {
      embeds: [
        {
          title: "Need help?",
          description:
            "Open a ticket and our team answers in a private channel.\n\n**Before you open one**\n- Check the FAQ channel\n- Have screenshots ready\n- One ticket per problem",
          color: 0x57f287,
          footer: { text: "Average reply time: 2 hours" },
        },
      ],
      components: [
        row({ type: 3, custom_id: "ticket_topic", placeholder: "Choose a topic", options: TOPICS }),
        row(button("Open a ticket", "ticket_open", 1, "🎫")),
      ],
    }),
  },
  {
    id: "ticket-panel-v2",
    name: "Ticket panel",
    description: "A support container with a topic menu and an open button.",
    variant: "Components V2",
    doc: message(
      "ticket-panel-v2",
      v2(
        container(
          0x57f287,
          section(
            "## Support\nOpen a ticket and our team answers in a private channel.",
            button("Open ticket", "ticket_open", 1, "🎫"),
          ),
          divider(),
          text("-# Pick a topic first so the right person sees it."),
          row({ type: 3, custom_id: "ticket_topic", placeholder: "Choose a topic", options: TOPICS }),
        ),
      ),
    ),
  },
  {
    id: "ticket-form",
    name: "Ticket form",
    description: "The modal a member fills in when opening a ticket.",
    variant: "Modal",
    doc: modal("ticket-form", {
      custom_id: "ticket_form",
      title: "Open a ticket",
      components: [
        text("Tell us what happened. A staff member will reply in your ticket channel."),
        {
          type: 18,
          label: "Topic",
          component: { type: 3, custom_id: "topic", placeholder: "Choose a topic", options: TOPICS },
        },
        {
          type: 18,
          label: "What happened?",
          description: "Steps, error messages, anything that helps",
          component: {
            type: 4,
            custom_id: "details",
            style: 2,
            placeholder: "When I click...",
            min_length: 20,
            max_length: 1500,
          },
        },
        { type: 18, label: "Screenshots", component: { type: 19, custom_id: "files", max_values: 3, required: false } },
      ],
    }),
  },
  {
    id: "leaderboard",
    name: "Leaderboard",
    description: "Top members by XP with page buttons.",
    variant: "Embed",
    doc: message(
      "leaderboard",
      {
        embeds: [
          {
            title: "Weekly leaderboard",
            description: ranks,
            color: 0xf0b232,
            fields: [
              { name: "Your rank", value: "#12", inline: true },
              { name: "Your XP", value: "3,420", inline: true },
            ],
            footer: { text: "Requested by $username" },
            timestamp: "2026-12-18T12:00:00.000Z",
          },
        ],
        components: [
          row(button("Previous", "lb_prev", 2, "◀️"), button("Next", "lb_next", 2, "▶️"), button("My rank", "lb_me", 1)),
        ],
      },
      WORLD,
    ),
  },
  {
    id: "leaderboard-v2",
    name: "Leaderboard",
    description: "Ranks in a container, the member's own rank below a divider.",
    variant: "Components V2",
    doc: message(
      "leaderboard-v2",
      v2(
        container(
          0xf0b232,
          text("## Weekly leaderboard"),
          text(ranks),
          divider(),
          section("**Your rank** #12 with 3,420 XP", thumb("$userAvatar")),
          row(button("Previous", "lb_prev", 2, "◀️"), button("Next", "lb_next", 2, "▶️")),
        ),
      ),
      WORLD,
    ),
  },
  {
    id: "shop",
    name: "Shop",
    description: "Items as fields and a menu to buy one.",
    variant: "Embed",
    doc: message("shop", {
      embeds: [
        {
          title: "Item shop",
          description: "Spend your coins on perks. You have **1,250** coins.",
          color: 0xeb459e,
          fields: ITEMS.map((i) => ({
            name: `${i.emoji} ${i.name}`,
            value: `${i.price} coins\n${i.about}`,
            inline: true,
          })),
        },
      ],
      components: [
        row({
          type: 3,
          custom_id: "shop_buy",
          placeholder: "Buy an item",
          options: ITEMS.map((i) => ({
            label: i.name,
            value: i.id,
            description: `${i.price} coins`,
            emoji: { name: i.emoji },
          })),
        }),
      ],
    }),
  },
  {
    id: "shop-v2",
    name: "Shop",
    description: "One section per item with its own buy button.",
    variant: "Components V2",
    doc: message(
      "shop-v2",
      v2(
        container(
          0xeb459e,
          text("## Item shop\nYou have **1,250** coins."),
          ...ITEMS.flatMap((i) => [
            divider(),
            section(`### ${i.emoji} ${i.name}\n${i.about}\n**${i.price}** coins`, button("Buy", `shop_buy_${i.id}`, 3)),
          ]),
        ),
      ),
    ),
  },
  {
    id: "poll",
    name: "Poll",
    description: "A question with one vote button per answer.",
    variant: "Embed",
    doc: message(
      "poll",
      {
        embeds: [
          {
            author: { name: "Poll by $username", icon_url: "$userAvatar" },
            title: "What should we play this weekend?",
            description: POLL.map(([e, n]) => `${e} ${n}`).join("\n"),
            color: 0x5865f2,
            footer: { text: "Voting ends in 24 hours" },
          },
        ],
        components: [row(...POLL.map(([e, n], i) => button(n ?? "", `poll_${i + 1}`, 2, e)))],
      },
      WORLD,
    ),
  },
  {
    id: "poll-v2",
    name: "Poll",
    description: "Question, answers and vote buttons in a container.",
    variant: "Components V2",
    doc: message(
      "poll-v2",
      v2(
        container(
          0x5865f2,
          text("### What should we play this weekend?"),
          row(...POLL.map(([e, n], i) => button(n ?? "", `poll_${i + 1}`, 2, e))),
          text("-# Poll by $username, voting ends in 24 hours"),
        ),
      ),
      WORLD,
    ),
  },
  {
    id: "verification",
    name: "Verification",
    description: "Members click to verify before they see the server.",
    variant: "Embed",
    doc: message("verification", {
      embeds: [
        {
          title: "Verify to get access",
          description: "To keep bots out, click **Verify** below. You get the Member role and every channel opens up.",
          color: 0x57f287,
          footer: { text: "Having trouble? Ask in #support" },
        },
      ],
      components: [
        row(button("Verify", "verify", 3, "✅"), link("Why do I need this?", "https://support.discord.com")),
      ],
    }),
  },
  {
    id: "verification-v2",
    name: "Verification",
    description: "A compact verify section with the button beside the text.",
    variant: "Components V2",
    doc: message(
      "verification-v2",
      v2(
        container(
          0x57f287,
          section(
            "## Verify to get access\nClick **Verify** to get the Member role. Every channel opens up after that.",
            button("Verify", "verify", 3, "✅"),
          ),
        ),
      ),
    ),
  },
  {
    id: "feedback-form",
    name: "Feedback form",
    description: "A modal with a rating, topics, a comment and a follow-up checkbox.",
    variant: "Modal",
    doc: modal("feedback-form", {
      custom_id: "feedback_form",
      title: "Send feedback",
      components: [
        {
          type: 18,
          label: "How was your experience?",
          component: {
            type: 21,
            custom_id: "rating",
            options: [
              { label: "Great", value: "great" },
              { label: "Okay", value: "okay", default: true },
              { label: "Bad", value: "bad" },
            ],
          },
        },
        {
          type: 18,
          label: "What is it about?",
          component: {
            type: 22,
            custom_id: "topics",
            min_values: 1,
            options: [
              { label: "Events", value: "events" },
              { label: "Moderation", value: "moderation" },
              { label: "Bots", value: "bots" },
            ],
          },
        },
        {
          type: 18,
          label: "Anything else?",
          component: { type: 4, custom_id: "comment", style: 2, required: false, max_length: 1000 },
        },
        { type: 18, label: "You can contact me about this", component: { type: 23, custom_id: "contact" } },
      ],
    }),
  },
]
