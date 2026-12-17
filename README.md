# DefeatStudio

Visual studio for [DefeatScript](https://github.com/bydefeat/DefeatScript), served locally from your bot's folder:

- **Designer:** embeds, buttons, menus, modals and Components V2, with a Discord-accurate preview.
- **Flows:** drag-and-drop workflows with arrows that compile to DefeatScript.
- **Playground:** run commands and flows against a simulated Discord, no token needed.
- **Bot:** start and stop your real bot with live logs and execution traces.

```sh
npm i -D @bydefeat/defeat.studio
npx defeat studio
```

Work in progress. Packages:

- [`@bydefeat/defeat.studio`](packages/studio): the local server and the UI.
- [`@bydefeat/defeat.sim`](packages/sim): a simulated Discord for DefeatScript.
- [`@bydefeat/defeat.preview`](packages/preview): a Discord-style message renderer for React.

License: LGPL-3.0-or-later.
