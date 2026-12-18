<p align="center">
  <img src="https://raw.githubusercontent.com/bydefeat/DefeatStudio/main/.github/icon.svg" alt="DefeatStudio" width="128" height="128">
</p>

<h1 align="center">@bydefeat/defeat.studio</h1>

<p align="center">
  A local web studio for <a href="https://github.com/bydefeat/DefeatScript">DefeatScript</a> bots: design messages, wire flows, test in a simulated Discord.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@bydefeat/defeat.studio"><img alt="npm version" src="https://img.shields.io/npm/v/%40bydefeat%2Fdefeat.studio?style=for-the-badge&labelColor=18181b&color=f59e0b&logo=npm&label=npm"></a>
  <a href="https://github.com/bydefeat/DefeatStudio/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/github/license/bydefeat/DefeatStudio?style=for-the-badge&labelColor=18181b&color=71717a"></a>
  <a href="https://discord.defeat.vn"><img alt="Discord" src="https://img.shields.io/badge/Discord-Join%20us-5865F2?style=for-the-badge&labelColor=18181b&logo=discord&logoColor=white"></a>
</p>

<p align="center">
  <a href="https://docs.defeat.vn/defeat-studio">Documentation</a> ·
  <a href="https://www.npmjs.com/package/@bydefeat/defeat.studio">npm</a> ·
  <a href="https://github.com/bydefeat/DefeatStudio/blob/main/CHANGELOG.md">Changelog</a>
</p>

DefeatStudio runs on your machine, from your bot's folder, and edits the files of your project:

- **Designer:** embeds, buttons, select menus, modals and Components V2, with a preview that looks like Discord. It writes the DefeatScript for you.
- **Flows:** drag-and-drop workflows with arrows, from a command, a button or an event through conditions to actions. Each flow compiles to a plain DefeatScript command file.
- **Playground:** run your commands and flows against a simulated Discord: no token, no server, the same replies a real bot would send.
- **Bot:** start and stop your real bot with live logs and a trace of every function it ran.
- **Files:** edit the command files in `commands/` and `slash/`, with DefeatScript checked as you type. `Ctrl+K` searches the text of every project file.

No account, no cloud: the server listens on `127.0.0.1` only and the interface ships inside the package.

## Install

In your bot's folder, with DefeatScript 1.5.2 or later:

```sh
npm i -D @bydefeat/defeat.studio
npx defeat studio
```

`defeat studio` finds the project from the working directory, starts the server on port 4747 (or the next free one) and opens the browser.

| Option       | Default | Meaning                                       |
| ------------ | ------- | --------------------------------------------- |
| `--port <n>` | `4747`  | The first port to try, `0` for any free port. |
| `--no-open`  | off     | Print the link without opening the browser.   |

From a script:

```ts
import { startStudio } from "@bydefeat/defeat.studio"

const studio = await startStudio({ root: process.cwd(), port: 4747, open: false })
console.log(studio.url)
await studio.close()
```

## Files

| File                             | Written by     |
| -------------------------------- | -------------- |
| `messages/<name>.message.json`   | Designer       |
| `flows/<name>.flow.json`         | Flows          |
| `commands/flows/<name>.js`       | Flows, on save |
| `slash/flows/<name>.js`          | Flows, on save |

The generated `.js` files are ordinary DefeatScript commands: your bot loads them without Studio installed. See [File formats](https://docs.defeat.vn/defeat-studio/guide/file-formats).

## Security

- Each start prints a link with a new random token. Opening it sets an `HttpOnly`, `SameSite=Strict` cookie, and every request needs that cookie.
- `Host` and `Origin` are checked, so websites in other tabs cannot reach the server.
- Studio reads and writes only inside `flows/`, `messages/`, `commands/` and `slash/`. `..`, absolute paths and symlinks leaving the project are refused.
- Studio never reads `.env` or the bot token. The Playground runs in a separate process.

See [Security](https://docs.defeat.vn/defeat-studio/guide/security).

## Packages

| Package                                        | What it is                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| [`@bydefeat/defeat.studio`](https://github.com/bydefeat/DefeatStudio/tree/main/packages/studio)   | The local server, the `defeat studio` entry and the interface.              |
| [`@bydefeat/defeat.sim`](https://github.com/bydefeat/DefeatStudio/tree/main/packages/sim)         | A simulated Discord for DefeatScript: gateway, REST, voice and more.        |
| [`@bydefeat/defeat.preview`](https://github.com/bydefeat/DefeatStudio/tree/main/packages/preview) | A Discord-style message, embed, Components V2 and modal renderer for React. |

The interface lives in `packages/studio-ui` (React, Vite) and builds into `packages/studio/dist/ui`.

## Development

Clone [DefeatScript](https://github.com/bydefeat/DefeatScript) next to this repository, then:

```sh
bun install
bun run build
bun run lint
bun run typecheck
bun test
bun run e2e
```

`example/` is a small bot to try Studio on.

## License

[LGPL-3.0-or-later](https://github.com/bydefeat/DefeatStudio/blob/main/LICENSE): the GNU Lesser General Public License, version 3 or (at your option) any later version. It adds permissions to the GNU General Public License version 3, in [COPYING](https://github.com/bydefeat/DefeatStudio/blob/main/COPYING).
