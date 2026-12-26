# End-to-end walkthrough

Runs paseo-bots in a throwaway Paseo daemon (no model, no accounts) and drives
Paseo's own web UI in headless Chromium, checking each feature as a user would.

```bash
cd e2e
npm install
npx playwright install chromium-headless-shell   # once
npm test                                          # or: node run.mjs --keep
```

- The daemon comes from `paseo-scripted-provider-testkit`: an isolated `PASEO_HOME`,
  the [scripted provider](https://www.npmjs.com/package/paseo-scripted-provider)
  as the only agent provider, and this checkout installed as `paseo-bots`.
  Replies are scripted, so every run is the same; nothing reaches a model.
- Screenshots of every step land in `e2e/out/`. A failing check prints the step,
  saves `out/failure.png`, and exits non-zero.
- `--keep` leaves the daemon running and prints its address, to poke at by hand.
- `CHROME_PATH=/path/to/chrome` uses a browser you already have.

What it covers: creating a bot from a role, chatting and streaming, renaming a
chat, pinning a bot to Paseo's sidebar with its status, the ready dot and clearing
it, reply notifications, the Chats settings, visible chat workspaces, switching
chats, a proposal that deletes a bot and recreates it under the same name, genui
cards with their buttons, and the Simplified Chinese UI.

## Learning command regression

Run `node learn-command.mjs` after the setup above. The scripted provider exposes
a native `/learn` command, so the test covers a normal Agent chat, rejection of
`/bot-learn` outside Bot chats, the dedicated Bots composer's `/learn`, and the
renamed command in Paseo's native view of the same bot.

## Listing images

`assets/icon.png` and the frames in `assets/promo/` (with Chinese copies in
`assets/promo/zh-CN/`) are generated from a staged crew of sample bots, so they
can be refreshed whenever the UI changes:

```bash
node promo-stage.mjs     # throwaway daemon with five sample bots, a team, routines and chats
node promo-dress.mjs     # real agent names and a library of skills and MCP servers
node promo-shoot.mjs     # cut the relevant parts of the UI into out-promo/cut-*.png
node promo-compose.mjs   # lay the cutouts into 3840×2160 frames and the icon
```

`promo-shoot.mjs` takes scene names (`pins`, `list`, `brief`, `research`, `release`,
`launch`, `team`, `proposal`, `routines`, `botsettings`, `library`, `apps`, `zh`, `avatars`) to redo
only some cutouts. The `apps` scene needs a Composio key in the test home's
`plugin-data/paseo-bots/composio.json`; it runs only when named and crops to the catalog so no account address shows. New chats need the scripted provider, so run `node promo-dress.mjs --undress`
before restaging the `proposal` chat, and dress again afterwards.
Stop the daemon from `out-promo/env.json` when you are done.
