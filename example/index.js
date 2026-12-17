import { DefeatClient } from "@bydefeat/defeatscript"

const client = new DefeatClient({
  token: process.env.DISCORD_TOKEN,
  prefixes: ["!"],
  commands: "./commands",
  applicationCommands: "./slash",
})

await client.login()
