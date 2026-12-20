// End-to-end walkthrough of paseo-bots: an isolated Paseo daemon with the scripted
// provider, this checkout installed as a plugin, and Paseo's web UI in headless Chromium.
// Usage: node run.mjs [--keep]   (see README.md)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startScriptedEnv } from "paseo-scripted-provider-testkit";

const here = path.dirname(fileURLToPath(import.meta.url));
const plugin = path.resolve(here, "..");
const out = path.join(here, "out");
const keep = process.argv.includes("--keep");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const bin = path.join(here, "node_modules", ".bin");
const env = await startScriptedEnv({
  pluginSource: path.join(here, "node_modules", "paseo-scripted-provider"),
  extraPlugins: [{ source: plugin, id: "paseo-bots" }],
  script: JSON.parse(fs.readFileSync(path.join(here, "script.json"), "utf8")),
  keep,
  extraEnv: { PATH: `${bin}${path.delimiter}${process.env.PATH}`, PASEO_WEB_UI_ENABLED: "true" },
});
const host = env.daemon.host;
const home = env.ws.paseoHome;
const paseo = (...args) => execFileSync(path.join(bin, "paseo"), ["--host", host, ...args], { encoding: "utf8" });

/** Replaces the reply the bot gives next (the provider reads the script on every turn). */
function reply(steps) {
  const script = JSON.parse(fs.readFileSync(env.ws.scriptFile, "utf8"));
  script.scenarios.default = steps;
  fs.writeFileSync(env.ws.scriptFile, JSON.stringify(script, null, 2));
}
const settings = () => JSON.parse(fs.readFileSync(path.join(home, "plugin-settings", "paseo-bots", "bots.json"), "utf8")).values;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

let step = "start";
let shots = 0;
const shot = (name) => page.screenshot({ path: path.join(out, `${String(++shots).padStart(2, "0")}-${name}.png`) });
const visible = (locator) => locator.filter({ visible: true }).first();
const text = (value, exact = true) => visible(page.getByText(value, { exact }));
const button = (name, exact = true) => visible(page.getByRole("button", { name, exact }));
/** React Native Web views move while they lay out, so press the centre of the element. */
async function press(locator, options = {}) {
  await locator.waitFor({ state: "visible", timeout: options.timeout ?? 15_000 });
  const box = await locator.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: options.button ?? "left" });
  await page.waitForTimeout(options.wait ?? 700);
}
const see = (locator, timeout = 15_000) => locator.waitFor({ state: "visible", timeout });
const chatRow = (title, state) => visible(page.getByRole("button", { name: state ? `${title}, ${state}` : new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, `) }));
async function send(message) {
  const box = visible(page.locator('textarea[aria-label^="Message "]'));
  await box.click({ force: true });
  await box.fill(message);
  await page.keyboard.press("Enter");
}
/** A bot's row in the Bots list (Paseo's sidebar may list it too once pinned). */
const botRow = (bot = "Assistant") => visible(page.locator('[data-testid^="bot-group-"]').getByRole("button", { name: bot, exact: true }));
/** The + beside a bot shows on hover. */
async function newChat(bot = "Assistant") {
  await botRow(bot).hover();
  await page.waitForTimeout(300);
  await press(visible(page.locator('[data-testid^="bot-group-"]').getByRole("button", { name: `New chat with ${bot}`, exact: true })), { wait: 1200 });
}
function check(condition, message) {
  if (!condition) throw new Error(message);
}
async function run(name, body) {
  step = name;
  process.stdout.write(`- ${name} … `);
  await body();
  await shot(name.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
  console.log("ok");
}

let failed = false;
try {
  await run("Open Paseo and Bots", async () => {
    await page.goto(`http://${host}/`);
    await press(text("Skip setup"), { timeout: 60_000, wait: 2000 });
    for (let i = 0; i < 3 && (await page.getByRole("button", { name: "Allow", exact: true }).count()); i++) await press(button("Allow"), { wait: 1500 });
    await press(text("Bots"), { wait: 2500 });
    await see(text("New bot"));
  });

  await run("Create a bot from a role", async () => {
    await press(text("New bot"), { wait: 1200 });
    await press(text("General assistant"), { wait: 2500 });
    await see(text("Assistant"));
    check(settings().bots.some((bot) => bot.name === "Assistant" && bot.provider === "scripted"), "the bot wasn't saved with the scripted provider");
  });

  await run("Chat with it", async () => {
    await send("Hello there");
    await see(text("Hello! I'm a scripted bot.", false));
  });

  await run("Fork a reply without sending or replacing the original draft", async () => {
    const input = visible(page.locator("textarea"));
    await input.fill("Unsent original");
    await press(page.getByRole("button", { name: "Fork chat from here" }).last(), { wait: 1000 });
    await see(text("chat-history.txt", false));
    check(await input.inputValue() === "", "fork should have an empty prompt");
    await see(chatRow("Hello there"));
    await send("Continue the fork");
    await see(chatRow("Continue the fork", "Done"));
    await press(chatRow("Hello there"), { wait: 1000 });
    check(await input.inputValue() === "Unsent original", "lost the source draft");
    await input.fill("");
  });

  await run("Switch to Paseo chat and back on this device", async () => {
    const toggle = async () => {
      await press(button("Bot list options"));
      await press(text("Use Paseo chat on this device"), { wait: 1500 });
    };
    await toggle();
    await see(text("Hello! I'm a scripted bot.", false));
    await see(visible(page.getByTestId("bots-paseo-chat")));
    await toggle();
    await visible(page.getByTestId("bots-paseo-chat")).waitFor({ state: "hidden" });
    await see(button("Fork chat from here"));
  });

  await run("Rename the chat", async () => {
    await press(chatRow("Hello there"), { button: "right" });
    await press(text("Rename"));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Trip planning");
    await page.keyboard.press("Enter");
    await see(chatRow("Trip planning"));
  });

  await run("Search by chat title and check the chat header menu", async () => {
    const search = visible(page.getByPlaceholder("Find bots or chats…"));
    await search.fill("planning trip");
    await see(chatRow("Trip planning"));
    await search.fill("no matching conversation");
    await see(text("No matching bots or chats"));
    await search.fill("");
    await press(page.getByRole("button", { name: "Bot actions", exact: true }).filter({ visible: true }).last());
    await see(text("Archive chat"));
    await page.keyboard.press("Escape");
  });

  await run("Toggle the sidebar and cancel bot archiving", async () => {
    await press(button("Hide bots sidebar"));
    await see(page.getByTestId("bots-rail-list"));
    await press(button("Show bots sidebar"));
    await press(botRow(), { button: "right" });
    let confirmation = "";
    page.once("dialog", async (dialog) => {
      confirmation = dialog.message();
      await dialog.dismiss();
    });
    await press(text("Archive bot"));
    check(confirmation.includes("Assistant") && confirmation.includes("Archived bots"), "missing archive warning");
    await see(chatRow("Trip planning"));
    check(!settings().bots.find((bot) => bot.name === "Assistant").archived, "cancel archived the bot");
    await press(chatRow("Trip planning"), { button: "right" });
    await see(text("Archive chat"));
    await page.keyboard.press("Escape");
  });

  await run("Pin the bot to Paseo's sidebar", async () => {
    await press(botRow(), { button: "right" });
    await press(text("Show in Paseo sidebar"), { wait: 1500 });
    check(settings().ui.sidebarBots.length === 1, "the pin wasn't saved");
    // Paseo's sidebar now lists the bot under Bots, left of the Bots screen.
    const rows = await page.getByText("Assistant", { exact: true }).filter({ visible: true }).all();
    const boxes = await Promise.all(rows.map((row) => row.boundingBox()));
    check(boxes.some((box) => box && box.x < 300), "no pinned row in Paseo's sidebar");
  });

  await run("A reply in another chat leaves a dot, opening it clears the dot", async () => {
    reply([{ chunks: ["Thinking it over… ", "still working… ", "done: here is the answer."], chunkDelayMs: 1200 }]);
    await newChat();
    await send("Plan my week");
    await see(chatRow("Plan my week", "Working"));
    await press(chatRow("Trip planning"), { wait: 500 });
    await see(chatRow("Plan my week", "Ready to review"), 20_000);
    await press(chatRow("Plan my week"), { wait: 300 });
    // The history shows at once from the cache (#27), and the dot clears (#16).
    await see(text("done: here is the answer.", false), 2000);
    await see(chatRow("Plan my week", "Done"), 10_000);
  });

  await run("Notify about replies in chats you aren't reading", async () => {
    const logs = paseo("plugin", "logs", "paseo-bots");
    check(/Reply notification for Assistant: sent/.test(logs), "no reply notification was sent");
  });

  await run("Chat settings and a visible workspace", async () => {
    await press(botRow(), { button: "right" });
    await press(text("Open bot settings", false), { wait: 1200 });
    if (await page.getByRole("button", { name: "Back to bot settings" }).filter({ visible: true }).count()) await press(button("Back to bot settings"));
    await press(text("Chats"));
    await see(text("Notify me"));
    await press(text("Background"));
    await press(text("Visible"), { wait: 1200 });
    check(settings().bots[0].chatWorkspace === "visible", "the workspace choice wasn't saved");
    reply([{ text: "Visible reply." }]);
    await newChat();
    await send("In the open");
    await see(text("Visible reply."));
    // Paseo's own workspace list shows the bot's workspace now.
    await see(text("Workspaces"));
    const workspaces = await page.getByText("Assistant", { exact: true }).filter({ visible: true }).count();
    check(workspaces >= 3, "the visible workspace isn't in Paseo's sidebar");
  });

  await run("Wrap long answer card questions", async () => {
    const label = "每个版本都有独立的手动备份。".repeat(6) + "重置时如何处理现有备份？";
    const result = await callTool(relayFor("In the open"), "show_card", {
      card: { kind: "form", title: "Backups", fields: [{ kind: "textarea", id: "backup", label }] },
    });
    check(result.includes("cardId"), result);
    const question = text(label);
    await see(question);
    check(await question.evaluate((el) => el.clientHeight > 30 && el.scrollWidth <= el.clientWidth + 1
      && el.scrollHeight <= el.clientHeight + 1), "the question was clipped");
  });

  await run("Apply a proposal that deletes the bot and recreates it (#28)", async () => {
    const relay = relayFor("In the open");
    const created = await callTool(relay, "propose_changes", {
      summary: "Recreate Assistant",
      changes: [{ type: "delete_bot", bot: "Assistant" }, { type: "create_bot", name: "Assistant", instructions: "Fresh start." }],
    });
    const proposalId = /Proposal (p-[a-z0-9]+)/.exec(created)?.[1];
    check(proposalId, `propose_changes returned ${created}`);
    reply([{ tools: [{ name: "mcp__bots__propose_changes", status: "completed", detail: { type: "unknown", input: {}, output: created } }], text: "Here's the card." }]);
    await send("Recreate yourself");
    await press(button("Apply changes", false), { wait: 3000 });
    check(!(await page.getByText("Couldn't save bots", { exact: false }).count()), "the save failed");
    const bots = settings().bots;
    check(bots.length === 1 && bots[0].name === "Assistant" && bots[0].soul === "Fresh start.", `bots after applying: ${JSON.stringify(bots.map((bot) => bot.name))}`);
  });

  await run("Render genui cards and send their choices", async () => {
    reply([{ text: 'Here is an estimate.\n\n```ui\n$seats = 12\n$plan = "Pro"\nprice = $plan == "Pro" ? 29 : 12\nCard("Estimate", [\n  Row([Choice($plan, ["Basic", "Pro"]), Slider($seats, 1, 50, label: "Seats")]),\n  Metric("Total", "$" + fmt(price * $seats)),\n  Button("Go with " + $plan, Send("Go with " + $plan), variant: "primary")\n])\n```\n' }]);
    await newChat();
    await send("Price it");
    await see(text("$348"));
    await press(text("Basic"));
    await see(text("$144"));
    await press(text("Go with Basic"), { wait: 2500 });
    check((await page.getByText("Go with Basic", { exact: true }).count()) >= 2, "the card's choice wasn't sent");
  });

  await run("Follow Paseo's language", async () => {
    await press(button("Settings", false), { wait: 1500 }).catch(() => page.goto(`http://${host}/settings`));
    await press(text("System"));
    await press(text("简体中文 - Simplified Chinese"), { wait: 1500 });
    await page.goBack().catch(() => {});
    await page.goto(`http://${host}/`);
    await see(text("机器人"), 20_000);
    await press(text("机器人"), { wait: 2500 });
    await see(text("新建机器人"));
    await press(text("Price it"), { wait: 1500 });
  });

  check(!pageErrors.length, `page errors:\n${pageErrors.join("\n")}`);
  console.log(`\nAll steps passed. Screenshots: ${out}`);
} catch (error) {
  failed = true;
  console.log("FAILED");
  console.error(`\n${step}: ${error instanceof Error ? error.message : String(error)}`);
  await page.screenshot({ path: path.join(out, "failure.png") }).catch(() => {});
} finally {
  await browser.close();
  if (keep) console.log(`Daemon left running at http://${host} (PASEO_HOME ${home})`);
  else await env.stop().catch(() => {});
}
process.exit(failed ? 1 : 0);

/** The bot-tools relay a chat was given, from the chat's saved agent config. */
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

/** Calls one of the plugin's bot tools the way the agent would (the scripted provider only displays tool calls). */
async function callTool({ url, token }, name, args) {
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: token, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const body = await response.json();
  return body.result?.content?.map((part) => part.text).join("\n") ?? JSON.stringify(body);
}
