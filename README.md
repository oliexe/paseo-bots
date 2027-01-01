<p align="center">
  <img src="https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/01-crew.png" width="900" alt="A crew of five bots inside Paseo">
</p>

# paseo-bots

Personal bots for [Paseo](https://paseo.sh). Give each bot instructions, a model, memory, skills and tools, then chat with it in Bots or let it run routines. New chats use background workspaces to keep them separate from the coding sidebar. Bots runs in the standard Paseo app; no custom build or host patch is required.

## Core Features

| Feature | Description |
| --- | --- |
| **Bots** | Instructions, provider and model, host, approval mode and an avatar. Start blank or from a role such as Email triage or Researcher, or ask a bot to set them up. |
| **Memory** | Each bot keeps a `MEMORY.md` it updates as it learns, and a daily log of its chats. |
| **Routines** | Cron schedules with time zones, fixed intervals, one-time runs and local webhooks. Manage run history, pause schedules and stop active runs. |
| **Teams** | Put bots on a team with a Chief of Staff, who takes your requests and hands parts to the others. Each team gets a tab and a pixel-art logo. |
| **Skills & Tools** | One library of skills and MCP servers, switched on per bot. Import skills from GitHub and MCP servers from Claude Code, Claude Desktop or Cursor. |
| **Learning** | Send `/learn` after a task and the bot writes it up as a skill. |
| **Connected apps** | Apps such as Gmail, Slack and Notion from [Composio's](https://composio.dev) catalog, with several named accounts per app. |
| **Paseo tools** | Bots can start other agents, open workspaces, set up schedules and use the browser. |
| **Interactive chat** | Review editable drafts, answer forms, select options and confirm actions in the conversation. Completed tool steps collapse together; search results have source cards. |
| **Conversations** | Threads beneath each bot, pinned chats, saved messages, search and device-local reply drafts. Handoff cards link to another bot's conversation. |
| **Avatars** | Built-in Blob, Sprout, Gem, Jelly, Visor, Patch, Pixel, Modern and Orbital generators with a seed and palette, plus custom image uploads. New bots start as blobs. No image service or API key is needed. |
| **Quick access** | A Bots entry in Paseo's sidebar, plus a row with avatar and status for each bot you pin there. Search bots and cached chat titles, drag bots to reorder them, and manage routines from Bot list options. `Mod+Alt+B` opens the first pinned bot's latest chat (or the first bot's); change the keys in Settings → Shortcuts. |
| **Notifications** | A Paseo notification when a reply finishes in a chat you aren't reading, per bot: for chats, for chats and routines, or off. Opening a chat clears its dot. |
| **Generative UI** | ```` ```ui ```` cards from the [genui](https://github.com/anh-chu/paseo-plugin-genui) plugin render in bot chats, and their buttons reply to the bot. |
| **Languages** | The UI follows Paseo's app language; Simplified Chinese, Korean and Spanish are included. |

## Screenshots

| | |
| --- | --- |
| ![Everything a bot needs](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/02-features.png) | ![Pin bots to the sidebar](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/03-sidebar.png) |
| ![Bot settings](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/04-settings.png) | ![Ask once, get the whole picture](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/05-brief.png) |
| ![Answers with sources](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/06-research.png) | ![Live cards](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/07-cards.png) |
| ![Skills and tools](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/08-skills.png) | ![Teams with a Chief of Staff](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/09-team.png) |
| ![Bots propose, you approve](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/10-approve.png) | ![Routines](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/11-routines.png) |
| ![Every chat at a glance](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/12-chats.png) | ![Over 2,000 connected apps](https://raw.githubusercontent.com/oliexe/paseo-bots/main/assets/promo/13-apps.png) |

## Install

Requires Paseo **0.18.0 or later** on the host and connected clients, with plugins enabled and an agent provider configured. Install a published release with:

```bash
paseo plugin install npm:@oliexe/paseo-bots
```

Or paste `npm:@oliexe/paseo-bots` into **Settings → Plugins → Plugin source** in Paseo. To update an npm installation, run `paseo plugin update paseo-bots`.

To run the current repository version, install a local checkout on the Paseo host:

```bash
git clone https://github.com/oliexe/paseo-bots.git
cd paseo-bots
npm ci
paseo plugin install "$PWD"
```

For an existing checkout, pull changes, run `npm ci`, then `paseo plugin reload paseo-bots`. Installations are per host; choose that host in Paseo when opening Bots.

Choose **Fork chat from here** on a prompt or completed reply to open a separate draft for the same bot. The removable text attachment includes user and assistant prose through that row (up to 1 MB). Files, tool outputs and interactive cards stay in the original conversation. Type a prompt and send when ready.

In the bot list options, **Use Paseo chat on this device** switches existing conversations to Paseo’s composer and installed timeline plugins on supported clients. Turn it off to use Bots’ bookmarks, forks, search and interactive cards. **Pinned bots open in** separately controls where Paseo sidebar shortcuts take you. On supported mobile clients, **+ → Attach in Paseo chat…** opens the native composer inside Bots, even from a new draft. Use **Back to Bots chat** to return.

You can use Bots through Paseo's desktop, browser or mobile client, including when the Paseo host runs on another machine. Separately, a bot's **Host** setting can send its chats to another machine. That target does not receive this installation's memory, skills, connected apps or bot tools, so handoffs and `/learn` are unavailable there. File uploads also require the bot to run on the host selected for Bots; images and text attachments work with other targets. For all features on another machine, install Bots there and select that installation in Paseo.

## Usage

### Getting started

1. Open **Bots** in Paseo's sidebar and press **New bot**: start blank, from a role, from a preset, or import a bot or team file.
2. Press **+** beside a bot to start a chat. Chats live in a background workspace; **Open in Paseo** shows one in Paseo's workspace view.
3. Open a bot's settings from the panel button in a chat: **Identity** (name, picture, voice), **Soul** (instructions), **Model** and **Permissions**.

You can also ask a bot to do the setup, for example "Create a research team of three bots". It shows the changes on a card, and nothing changes until you press **Apply changes**.

### Chats

- Search by bot details or chat title in the sidebar. Collapse the sidebar to keep bot avatars and status indicators visible.
- In an existing chat, choose **⋯ → Archive chat** to archive just that conversation immediately.
- Use the model picker to manage profiles and provider options. Bots remembers your selection per bot on this device. On supported local hosts you can switch providers with your next message. **Shift+Tab** cycles modes.
- The composer follows Paseo's **Settings → Send shortcut**. With **Enter**, Enter sends and Shift+Enter inserts a newline; with **Cmd/Ctrl+Enter**, Enter inserts a newline and only Cmd/Ctrl+Enter sends. Either way, the send key uses the **Default send** setting (Interrupt, Steer, Queue) while a bot is working.

- Pin bots and chats, search bots, save messages, and use **Find in chat**.
- Bots can ask you things with cards: confirmations, choices, forms and editable drafts.
- **Show in Paseo sidebar** gives a bot its own sidebar row with live status.
- **Auto-rename** in a chat's menu shows the active model and titles the chat from its messages using a Paseo provider or a local Claude Code, Codex or Gemini CLI (configured under **Settings → Plugins → Bots**, **Bot list options → Auto-rename settings**, or inline inside **Rename**). In **Rename**, **Auto-summarize** fills in a suggestion you can edit first, and lets you switch the summary model for **Use once** or **Save as default**.
- **Chats → Notify me** sends a notification when a reply lands in a chat you aren't reading.
- Unsent replies are kept per device. **Stop agent** interrupts a bot without losing the chat.

### Memory

Each bot keeps a `MEMORY.md` that it updates as it learns ("Remember that I prefer short answers"), plus a daily log of its chats. Edit both, and undo changes, under **Memory** in the bot's settings.

### Routines

Under **Routines** in a bot's settings, press **New routine** and give it a prompt and a schedule: a preset, a cron expression, an interval, once, or a webhook. By default each run gets its own chat (or one ongoing chat, see **Same chat** below); **Post results to** collects them in one place. Enable **Archive successful runs** to move each successful run chat into history once its result posts. This is off by default. Failed or canceled runs and runs whose result could not be posted stay open. A scheduled or webhook run that waits 30 minutes for an approval fails and says what it asked for, so later runs aren't skipped as busy. **Bot list options → Manage routines** shows every routine with run history, pause and stop.

Set **Chat for each run** to **Same chat** when a routine should keep one conversation, such as a briefing or reminder the person may answer: the first run opens the routine's chat, and later runs queue in it behind whatever it is doing, so the chat keeps its context. If that chat is archived or gone, the next run opens a new one and uses it from then on. Webhook routines always get a new chat for each run.

#### Scheduled delivery

Choose a mode under **Routines → Results → Scheduled delivery**. The choice applies to the next scheduled run. It leaves **Run now**, webhooks, follow-ups and Paseo's native chat unchanged.

| Mode | What appears in Bots |
| --- | --- |
| Normal chat (default) | The usual prompts, steps and replies. |
| All reports | The final reply in the original conversation. |
| Changes only | A report unless the bot explicitly confirms no changes with `{"routine":"unchanged"}`. |
| Exceptions only | A report unless the bot explicitly confirms a successful check with `{"routine":"ok"}`. |
| Background only | Failures, approvals and explicit alerts. Successful reports stay in run history. |

In the last four modes, **Show run details** reveals the prompt and intermediate steps. A response consisting only of `NO_REPLY`, `[NO_REPLY]`, `NO_REPLAY`, `[SILENT]` or `HEARTBEAT_OK` stays in history without a new row, activity bump, results card or notification. The optional results chat gets a summary card for a delivered result. Open the original chat from **Runs** to inspect it. Failures and requests for approval stay visible. Notification preferences still apply.

Bots adds a short instruction for the selected policy at dispatch. For change detection, give the bot access to a baseline, for example by choosing **Same chat** or pointing it to a saved snapshot. The bot makes the comparison. Without the exact quiet response, conditional modes deliver the reply, including uncertainty or malformed verdicts. In background mode the bot can start a message with `[ROUTINE_ALERT]` to flag an issue.

Routines run on the Paseo host while the daemon is up, and need the `paseo` CLI on its `PATH`. Webhooks accept `POST` from that computer only.

### Teams

Open **Team map → New team**, choose its members and a **Lead** (its Chief of Staff), and send your requests to the lead, who hands work to the others. **Permissions → Contact other bots** controls whether a bot may ask others for help. **Team map → Team file** imports and exports bots and teams.

### Skills, tools and apps

Open **Skills & Tools** at the bottom of the bot list, then switch items on for each bot under its **Skills** and **Access** settings.

- **Skills**: import from GitHub or write your own. Send `/learn` after a task and the bot writes what worked up as a skill. In Paseo's standard agent chat, use `/bot-learn` for a bot; `/learn` remains available to the agent provider.
- **MCP servers**: add one, or import from Claude Code, Claude Desktop or Cursor. Remote servers support OAuth.
- **Connected apps**: sign in to [Composio](https://composio.dev) and connect Gmail, Slack, Notion and 2,000 more. Bots can have several named accounts per app, or be limited to read-only or chosen tools. Your credentials stay on the host.
- **Paseo tools**: bots can start agents, open workspaces and terminals, set up schedules and use the browser.
- **Delegated agent reports**: when a bot chat starts a subagent in a project workspace, Bots marks that agent for the chat, and marks the workspace too when it is a worktree. After `paseo agent detach`, and for a new agent started later in a marked worktree, each finished, failed or canceled turn comes back to the chat with its outcome and, when found, a short excerpt of the reply (before that, Bots leaves it to Paseo's own subagent notice). A main checkout's workspace marker is never written and never used, a worktree marker never covers agents started before the delegation, and archiving the bot chat clears its workspace markers. The marker is plain agent or workspace metadata (`paseo-bots.report-to`) that any Paseo client could also set, so reports still go only to a live bot chat, never come from a bot chat, and open with the usual not-from-your-user header. Opt an agent out with `paseo agent update <id> --label paseo-bots.report-on-finish=false`. The agent also gets a `paseo-bots.report-to-chat` label, so it stays in the chat's subagents bar, marked *detached*, after `paseo agent detach`.

### Avatars

New bots start as a **Blob**. Under **Identity → Picture**, choose another style (Sprout, Gem, Jelly, Visor, Patch, Pixel, Modern or Orbital), pin a colour, press **New face** for another look, or use your own image.

## Same-host integrations

Trusted clients can call two RPCs on `paseo-bots` through the local Paseo daemon.

- `bots.list` takes `{}` and returns `{ bots: [{ id, name }] }` for active bots on this host.
- `bots.chat.create` takes `{ botId, title?, agentId?, firstMessage? }` and returns `{ agentId, workspaceId }` for an idle chat with the bot’s settings, memory and tools. Pass the first message to select playbooks, then send it once through the Paseo agent API.

Supply a fresh UUID as `agentId` and reuse it on retries to recover the same active chat. An ID belonging to another bot is rejected. Omit it to create a new chat each time. Integrations should authorize senders before forwarding messages. Separate chats with the same bot share its memory and tool access.

## Development

```bash
npm ci
npm test
npm run typecheck
paseo plugin reload paseo-bots
```

The reload command applies changes to a local checkout already installed on that host. `paseo plugin ls` shows its status; `paseo plugin logs paseo-bots` shows startup and runtime errors. Source changes do not require restarting the Paseo daemon.

## Releases

Releases are automated with [Release Please](https://github.com/googleapis/release-please) and npm trusted publishing. Nobody bumps versions or edits `CHANGELOG.md` by hand.

1. Write commit messages (or squash-merge PR titles) as conventional commits. `feat:` raises the minor version while the plugin is below 1.0, `fix:` and `perf:` raise the patch, and `feat!:` or a `BREAKING CHANGE:` footer marks a breaking change. `docs:` shows in the changelog without a release of its own; `chore:`, `test:`, `ci:` and `refactor:` are left out.
2. Each push to `main` updates an open **chore: release x.y.z** pull request. It bumps `package.json`, `npm-shrinkwrap.json` and `shared/version.ts`, and adds the new section to `CHANGELOG.md`.
3. Merging that pull request tags `vx.y.z`, creates the GitHub release, runs the typecheck, tests and `npm run check:release`, and publishes `@oliexe/paseo-bots` to npm with provenance. The registry picks up the new version on its next sync.

`npm run check:release` checks what the registry needs: versions in step, the icon and screenshots present and packed, and overviews without install commands or em dashes. CI runs it on every pull request.
