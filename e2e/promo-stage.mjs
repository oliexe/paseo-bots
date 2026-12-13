// Stages a demo crew for the listing images: an isolated Paseo daemon with the scripted
// provider, five bots with routines and a team, and a handful of chats with canned replies.
// Leaves the daemon running and writes its address to out-promo/env.json for promo-shoot.mjs.
// Usage: node promo-stage.mjs   (CHROME_PATH as for run.mjs)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startScriptedEnv } from "paseo-scripted-provider-testkit";

const here = path.dirname(fileURLToPath(import.meta.url));
const plugin = path.resolve(here, "..");
const out = path.join(here, "out-promo");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const bin = path.join(here, "node_modules", ".bin");
const env = await startScriptedEnv({
  pluginSource: path.join(here, "node_modules", "paseo-scripted-provider"),
  extraPlugins: [{ source: plugin, id: "paseo-bots" }],
  script: JSON.parse(fs.readFileSync(path.join(here, "script.json"), "utf8")),
  keep: true,
  extraEnv: { PATH: `${bin}${path.delimiter}${process.env.PATH}`, PASEO_WEB_UI_ENABLED: "true" },
});
const host = env.daemon.host;
const home = env.ws.paseoHome;
const profile = path.join(out, "profile");
fs.writeFileSync(path.join(out, "env.json"), JSON.stringify({ host, home, profile, scriptFile: env.ws.scriptFile }, null, 2));

function reply(steps) {
  const script = JSON.parse(fs.readFileSync(env.ws.scriptFile, "utf8"));
  script.scenarios.default = steps;
  fs.writeFileSync(env.ws.scriptFile, JSON.stringify(script, null, 2));
}

const context = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROME_PATH || undefined,
  viewport: { width: 1500, height: 940 },
  deviceScaleFactor: 2,
  colorScheme: "dark",
});
const page = context.pages()[0] ?? (await context.newPage());
const visible = (locator) => locator.filter({ visible: true }).first();
const text = (value, exact = true) => visible(page.getByText(value, { exact }));
const button = (name, exact = true) => visible(page.getByRole("button", { name, exact }));
async function press(locator, options = {}) {
  await locator.waitFor({ state: "visible", timeout: options.timeout ?? 15_000 });
  const box = await locator.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: options.button ?? "left" });
  await page.waitForTimeout(options.wait ?? 700);
}
const see = (locator, timeout = 15_000) => locator.waitFor({ state: "visible", timeout });
async function send(message) {
  const box = visible(page.locator('textarea[aria-label^="Message "]'));
  await box.click({ force: true });
  await box.fill(message);
  await page.keyboard.press("Enter");
}
const botRow = (bot) => visible(page.locator('[data-testid^="bot-group-"]').getByRole("button", { name: bot, exact: true }));
async function newChat(bot) {
  await botRow(bot).hover();
  await page.waitForTimeout(300);
  await press(visible(page.locator('[data-testid^="bot-group-"]').getByRole("button", { name: `New chat with ${bot}`, exact: true })), { wait: 1200 });
}
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });

const CREW = [
  {
    type: "update_bot", bot: "Assistant", name: "Mira", title: "Chief of Staff",
    description: "Plans your day, keeps the crew in sync and follows up so nothing slips.",
    avatar: { colour: 5 },
  },
  {
    type: "create_bot", name: "Atlas", role: "research", title: "Research with sources",
    description: "Digs into a question, compares the options and cites every claim.",
    avatar: { colour: 4 },
  },
  {
    type: "create_bot", name: "Juno", role: "inbox", title: "Inbox triage",
    description: "Sorts the inbox, drafts replies in your voice and flags what's urgent.",
    avatar: { colour: 6 },
  },
  {
    type: "create_bot", name: "Forge", role: "ops", title: "Releases and on-call",
    description: "Watches deploys, writes release notes and pages you only when it matters.",
    avatar: { colour: 2 },
  },
  {
    type: "create_bot", name: "Pixel", role: "community", title: "Community and launches",
    description: "Drafts launch posts, answers the community and spots trends early.",
    avatar: { colour: 1 },
  },
  {
    type: "create_team", name: "Studio", lead: "Mira", members: ["Mira", "Atlas", "Juno", "Forge", "Pixel"],
    instructions: "We're a small product studio. Keep replies short and link your sources.",
  },
  { type: "add_routine", bot: "Mira", name: "Morning brief", instructions: "Summarise today's calendar, open threads and what each bot is working on.", schedule: { type: "daily", time: "08:00", weekdays: [1, 2, 3, 4, 5] } },
  { type: "add_routine", bot: "Juno", name: "Inbox sweep", instructions: "Triage new mail, draft replies for anything routine and flag what needs me.", schedule: { type: "interval", every_minutes: 120 } },
  { type: "add_routine", bot: "Atlas", name: "Competitor watch", instructions: "Check competitors' changelogs and pricing pages and report what changed.", schedule: { type: "daily", time: "09:30", weekdays: [1] } },
  { type: "add_routine", bot: "Forge", name: "Release notes", instructions: "Write this week's release notes from merged pull requests.", schedule: { type: "daily", time: "16:00", weekdays: [5] } },
  { type: "add_routine", bot: "Forge", name: "Deploy alerts", instructions: "When a deploy webhook arrives, check the rollout and report problems.", schedule: { type: "webhook" } },
  { type: "add_routine", bot: "Pixel", name: "Community digest", instructions: "Summarise this week's community questions and what people are asking for.", schedule: { type: "daily", time: "17:00", weekdays: [3] } },
];

const BRIEF = `Good morning! Here's your **Thursday**.

**Today**
- 10:00 Design review with Lena *(I've put the open questions in the doc)*
- 13:30 Investor update call
- 16:00 Ship **v2.4** (Forge says the release looks green)

**Waiting on you**
1. Approve Juno's reply to the Acme renewal
2. Pick a vector database (Atlas compared three)
3. Sign off Pixel's launch post

I'll check back at 15:00 and nudge anyone who's late.`;

const RESEARCH = `I compared the three that fit our scale. **Short answer: pgvector**, since we already run Postgres.

| | pgvector | Qdrant | Pinecone |
|---|---|---|---|
| Hosting | In our Postgres | Self-host or cloud | Managed only |
| 1M vectors, p95 | ~18 ms | ~9 ms | ~12 ms |
| Cost at our size | $0 extra | ~$45/mo | ~$70/mo |
| Filtering | SQL | Rich payloads | Metadata |

Qdrant is faster, but the gap doesn't matter below ~10M vectors. Sources: pgvector benchmarks [1], Qdrant docs [2], Pinecone pricing [3].

I saved this to memory, so the crew won't ask again.`;

const INBOX = `Three things need you; the other **41** are handled.

1. **Acme renewal**: they want a 12% discount. I drafted a reply offering 8% with annual billing.
2. **Security questionnaire** from Northwind, due Friday. I filled in 31 of 36 answers.
3. **Lena**: moved the design review to 10:00. I accepted it.

Newsletters archived, receipts filed to *Finance*, 6 replies sent from your templates.`;

const RELEASE = `v2.4 is rolling out. Here's where it stands:

\`\`\`ui
Card("Release v2.4", [
  Row([Metric("Rollout", "62%", tone: "info"), Metric("Error rate", "0.03%", note: "−40% vs v2.3", tone: "good"), Metric("p95 latency", "182 ms", tone: "good")]),
  Progress(62, label: "Regions live", tone: "info"),
  Table(["Check", "Status"], [["Migrations", Badge("Done", tone: "good")], ["Canary", Badge("Healthy", tone: "good")], ["EU rollout", Badge("In progress", tone: "info")]]),
  Row([Button("Roll out everywhere", Send("Roll out v2.4 everywhere"), variant: "primary"), Button("Pause", Send("Pause the rollout"))])
])
\`\`\`
`;

const LAUNCH = `Here are two takes for tomorrow's launch post. I kept both under 280 characters.

**A: Straight**
> v2.4 is out: search that's 3× faster, offline drafts, and a brand-new mobile app. Update today →

**B: Playful**
> We made search so fast it finishes before you do. v2.4 also brings offline drafts and a new mobile app.

I'd go with **B** for X and **A** for LinkedIn. Want me to schedule them for 9:00?`;

try {
  await page.goto(`http://${host}/`);
  await press(text("Skip setup"), { timeout: 60_000, wait: 2000 });
  for (let i = 0; i < 3 && (await page.getByRole("button", { name: "Allow", exact: true }).count()); i++) await press(button("Allow"), { wait: 1500 });
  await press(text("Bots"), { wait: 2500 });
  await press(text("New bot"), { wait: 1200 });
  await press(text("General assistant"), { wait: 2500 });
  await see(text("Assistant"));

  // The crew arrives through a proposal card, the way a bot sets things up.
  reply([{ text: "On it." }]);
  await send("Set up my studio crew");
  await see(text("On it."));
  const relay = relayFor("Set up my studio crew");
  const created = await callTool(relay, "propose_changes", { summary: "Set up the Studio crew: five bots, their routines and a team", changes: CREW });
  if (!/Proposal (p-[a-z0-9]+)/.test(created)) throw new Error(`propose_changes returned ${created}`);
  reply([{ tools: [{ name: "mcp__bots__propose_changes", status: "completed", detail: { type: "unknown", input: {}, output: created } }], text: "Here's the crew I'd set up. Apply it and they'll start on their routines." }]);
  await send("Looks good, show me the plan");
  await see(button("Apply changes", false), 20_000);
  await page.waitForTimeout(1500);
  await shot("proposal");
  await press(button("Apply changes", false), { wait: 4000 });
  await see(botRow("Atlas"), 20_000);

  const chats = [
    ["Atlas", "Which vector database should we use?", RESEARCH],
    ["Juno", "Anything urgent in my inbox?", INBOX],
    ["Forge", "How's the v2.4 rollout going?", RELEASE],
    ["Pixel", "Draft tomorrow's launch post", LAUNCH],
    ["Mira", "What's on my plate today?", BRIEF],
  ];
  for (const [bot, question, answer] of chats) {
    reply([{ chunks: answer.match(/[\s\S]{1,120}/g), chunkDelayMs: 40 }]);
    await newChat(bot);
    await send(question);
    await page.waitForTimeout(3500);
  }
  for (const bot of ["Mira", "Atlas", "Juno"]) {
    await press(botRow(bot), { button: "right" });
    await press(text("Show in Paseo sidebar"), { wait: 1200 });
    await page.keyboard.press("Escape");
  }
  // One bot still working, so the sidebar shows a live status.
  reply([{ chunks: ["Reading this week's threads… ", "grouping the questions… ", "almost done."], chunkDelayMs: 60_000 }]);
  await newChat("Pixel");
  await send("Summarise this week's community questions");
  await page.waitForTimeout(2000);
  await press(visible(page.getByRole("button", { name: /^What's on my plate today\?, / })), { wait: 2000 });
  await shot("overview");
  console.log(`Staged. Daemon at http://${host} (PASEO_HOME ${home}). Raw shots in ${out}`);
} catch (error) {
  await shot("failure").catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  await context.close();
}
process.exit(process.exitCode ?? 0);

function relayFor(title) {
  const root = path.join(home, "agents");
  for (const folder of fs.readdirSync(root)) {
    for (const file of fs.readdirSync(path.join(root, folder))) {
      const raw = fs.readFileSync(path.join(root, folder, file), "utf8");
      const agent = JSON.parse(raw);
      if ((agent.title ?? agent.name) !== title) continue;
      const url = /http:\/\/127\.0\.0\.1:\d+\/bots\/[^"\\]+/.exec(raw)?.[0];
      const token = /Bearer [a-f0-9]+/.exec(raw)?.[0];
      if (url && token) return { url, token };
    }
  }
  throw new Error(`no relay for the chat ${title}`);
}

async function callTool({ url, token }, name, args) {
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: token, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const body = await response.json();
  return body.result?.content?.map((part) => part.text).join("\n") ?? JSON.stringify(body);
}
