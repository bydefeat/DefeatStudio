# @bydefeat/defeat.preview

Discord-style message, embed, Components V2, poll and modal renderer for React 19, styled with Tailwind CSS v4.

```tsx
import { MessagePreview, PreviewProvider } from "@bydefeat/defeat.preview"

<PreviewProvider world={world}>
  <MessagePreview message={{ content: "**Hello**", embeds: [{ title: "Hi", color: 0x5865f2 }] }} />
</PreviewProvider>
```

`PreviewProvider` takes `world`, `labels`, `asset` (maps image URLs) and `timeZone`. Embed timestamps and `<t:...>` tags render in the viewer's local time like Discord; pass an IANA zone such as `timeZone="UTC"` for output that does not depend on the machine (static sites, snapshots).

Interactive selects and modals keep their own state until their payload changes; a new component or modal (by content) starts fresh, so consumers never need to remount them. Modal fields are linked to their labels and descriptions (`label for`, `aria-labelledby`, `aria-describedby`).

Exports: `MessagePreview`, `ModalPreview`, `Messages`, `ChatPreview`, `PreviewProvider`, `Markdown`, `inline`, `formatTime(date, style?, timeZone?)`, `PALETTE`, `defaultLabels`, `looseFiles` and the payload types.

## Styling

The components ship Tailwind class names, so add the package to your Tailwind sources:

```css
@source "../node_modules/@bydefeat/defeat.preview/dist";
```

Light and dark colors follow the current Discord client and switch with Tailwind's `dark:` variant. Every color is a `--dc-*` CSS variable set by `PALETTE` on the message list, so you can override any of them.

## Font

Sizes, weights and line heights match Discord. The font stack starts with `"gg sans"`, then falls back to your `--font-sans` (or the system sans-serif). Discord's font is not bundled: load `gg sans` yourself if you have a license for it, otherwise your own sans font is used.

## License

LGPL-3.0-or-later.
