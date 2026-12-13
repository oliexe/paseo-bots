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
