# Changelog

## 1.1.2

### @bydefeat/defeat.sim 1.1.1

- The worker has an `expand` method that loads JavaScript and TypeScript command files and returns their commands without starting a session, so a caller can check them first.

### @bydefeat/defeat.studio

- Needs `@bydefeat/defeat.sim` 1.1.1.
- Playground: a JavaScript or TypeScript command file (in `commands/` or `slash/`) whose DefeatScript does not compile is skipped with a warning, like a broken `.ds` file, instead of failing the whole start.
- Flows: buttons at the left of the toolbar and next to Generated code hide and show the flow list and the inspector, and the choice is remembered. A window narrower than 1100 px starts with the flow list hidden, so the canvas keeps room.

## 1.1.1

### @bydefeat/defeat.preview 1.0.1

- An image that cannot load (an avatar, an author or footer icon, a thumbnail, an image or a gallery item) shows a placeholder tile instead of the browser's broken image icon.
- The modal paragraph input grows with its text instead of showing a resize grip.

### @bydefeat/defeat.studio

- Flows: adding a template that is already in the project asks first, and its commands get free names (`!rank` becomes `!rank-2`) instead of answering twice. Duplicating a flow renames its command the same way.
- Flows: two flows with the same command (prefix name or alias, slash command, context menu, component custom ID) are a problem on both trigger nodes.
- Flows: fit view leaves a margin around the nodes, Escape closes the node picker, and the picker closes when you click elsewhere or switch flows.
- Flows: on a narrow window the flow name stays readable, Save and Run become icons and the minimap hides. The active flow scrolls into view in the sidebar, flows sort by name with numbers in order, a prefix command no longer offers "Reply to interaction", and "1 field(s)" reads "1 field".
- Playground: below 1024 px wide the page scrolls instead of squeezing the editor to nothing under the trace.
- Playground: a syntax error in the editor no longer stops every command. The project's commands still run and the editor says its code is not loaded. A broken command file in the project is skipped with a warning.
- Playground: the code editor uses the app font, the completion list closes when the editor loses focus, and event descriptions end with an ellipsis.
- Designer: a long title or summary no longer pushes the form wider than its pane, and the preview keeps room on a narrow window. The sample values panel remembers whether it is open.
- Designer: switching to Components V2 lists what V2 has no place for (author icon, links, timestamp, footer icon) and asks first. Undo brings it back.
- Designer: messages sort by name with numbers in order and the active one scrolls into view. Empty sample value rows line up, function descriptions show their code as chips, and the JSON tab's menu only lists what applies to it.
- Brand, danger and success colours have at least 4.5:1 contrast with their text in both themes.
- The Bot page's Start button no longer moves when the status changes. The command palette shows modals with the window icon. The header fits at narrow widths.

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
