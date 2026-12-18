# Changelog

## 1.1.0

### @bydefeat/defeat.sim

- The simulated Minecraft server speaks the Minecraft Server Management Protocol of DefeatMinecraft 1.1: the allowlist (shared with the RCON `whitelist` command), bans, IP bans, operators, kicks, system messages, saving, stopping, server settings and game rules, with a `Bearer` secret like a real server. Changes send the same notifications a real server does, and the `survival` server in the options gets `management`.
- The 21 new DefeatMinecraft events can be fired: `playerJoin` and `playerLeave` change the players online, the others send their notification.
- The simulated server is Paper 1.21.11 (protocol 774), a version that has the protocol. Its allowlist, bans, operators, settings and game rules start over for every example.

### @bydefeat/defeat.studio

- Needs `@bydefeat/defeat.sim` 1.1.0, so the Playground runs the DefeatMinecraft management functions and events.
- The function and event lists know the 19 management functions and 21 events of DefeatMinecraft 1.1.
- The header shows the DefeatStudio pen nib, the same icon as the tab, instead of a generic workflow glyph.

## 1.0.1

### @bydefeat/defeat.sim

- The simulator removes its temporary folder (`defeat-sim-<pid>` in the system temp folder) when its process exits, also when Studio closes the connection. Folders left by a process that was killed are removed the next time a simulator starts.

### @bydefeat/defeat.studio

- Needs `@bydefeat/defeat.sim` 1.0.1, so the Playground no longer leaves temporary folders behind.
- Designer: a sample value typed right after an edit no longer undoes that edit. The sample values panel used to save the whole message from the copy shown in the preview, which can lag behind on a busy machine.

## 1.0.0

First release of three packages.

### @bydefeat/defeat.studio

- `defeat studio` (DefeatScript 1.5.2 or later) starts a local server for the project and opens the browser. `startStudio({ root, port, open })` does the same from a script.
- Designer: embeds, buttons, select menus, modals and Components V2 with a Discord-style preview, a checker for Discord's limits, and the DefeatScript to copy. Documents are saved in `messages/`.
- Flows: a node editor for prefix commands, slash and context menu commands, buttons and events. Nodes for conditions, variables, loops and every DefeatScript function of the project, with a checker for missing inputs and cycles. Saving writes `flows/<name>.flow.json` and the generated command in `commands/flows/` or `slash/flows/`.
- Playground: runs commands and flows against `@bydefeat/defeat.sim`, in a separate process, and shows the replies, the state of the simulated server and the trace.
- Bot: starts and stops the bot with `npm start`, with live logs and the DefeatScript trace.
- Security: `127.0.0.1` only, a token traded for an `HttpOnly` cookie, `Host` and `Origin` checks, files limited to `flows/`, `messages/`, `commands/` and `slash/`.
- An interface without native browser controls: custom selects, color pickers, dialogs and context menus, light and dark themes, a command palette (`Ctrl+K`) and keyboard shortcuts.

### @bydefeat/defeat.sim

- A simulated Discord for DefeatScript: gateway, REST, interactions, voice, Lavalink, Minecraft, Mojang, OAuth and CDN, with one fixed world.
- Deterministic runs: the clock, randomness, timers and DNS are fixed while it runs.
- `runExample` runs a DefeatScript example and compares its replies; a worker entry runs it in a child process.

### @bydefeat/defeat.preview

- React components that draw messages like Discord: markdown, mentions, embeds, attachments, buttons, select menus, Components V2 and modals, in light and dark themes.
- `Messages` makes buttons and menus interactive; `PreviewProvider` sets the labels, the world used for mentions and how asset URLs load.
