# @bydefeat/defeat.preview

Discord-style message, embed, Components V2, poll and modal renderer for React 19, styled with Tailwind CSS v4.

```tsx
import { MessagePreview, PreviewProvider } from "@bydefeat/defeat.preview"

<PreviewProvider world={world}>
  <MessagePreview message={{ content: "**Hello**", embeds: [{ title: "Hi", color: 0x5865f2 }] }} />
</PreviewProvider>
```

Exports: `MessagePreview`, `ModalPreview`, `Messages`, `ChatPreview`, `PreviewProvider`, `Markdown`, `inline`, `formatTime`, `PALETTE`, `defaultLabels`, `looseFiles` and the payload types.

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
