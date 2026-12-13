// Captures the raw listing screenshots from the crew promo-stage.mjs left running.
// Usage: node promo-shoot.mjs [scene ...]   (all scenes when none are named)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "out-promo");
const { host, home, profile, scriptFile } = JSON.parse(fs.readFileSync(path.join(out, "env.json"), "utf8"));

const context = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROME_PATH || undefined,
  viewport: { width: 1500, height: 940 },
  deviceScaleFactor: 3,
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
const chat = (title) => visible(page.getByRole("button", { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, `) }));
const shot = (name, clip) => page.screenshot({ path: path.join(out, `${name}.png`), ...(clip ? { clip } : {}) });

function reply(steps) {
  const script = JSON.parse(fs.readFileSync(scriptFile, "utf8"));
  script.scenarios.default = steps;
  fs.writeFileSync(scriptFile, JSON.stringify(script, null, 2));
}
const see = (locator, timeout = 15_000) => locator.waitFor({ state: "visible", timeout });
async function send(message) {
  const box = visible(page.locator('textarea[aria-label^="Message "]'));
  await box.click({ force: true });
  await box.fill(message);
  await page.keyboard.press("Enter");
}
async function newChat(bot) {
  const group = page.locator('[data-testid^="bot-group-"]');
  await visible(group.getByRole("button", { name: bot, exact: true })).hover();
  await page.waitForTimeout(300);
  await press(visible(group.getByRole("button", { name: `New chat with ${bot}`, exact: true })), { wait: 1200 });
}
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

async function openBots() {
  await page.goto(`http://${host}/`);
  await page.waitForTimeout(2500);
  await press(text("Bots"), { wait: 2500 });
}
/** Hides the bot overview panel on the right so the chat gets the room. */
async function closePanel() {
  const close = page.getByRole("button", { name: /close/i }).filter({ visible: true });
  for (const handle of await close.all()) {
    const box = await handle.boundingBox();
    if (box && box.x > page.viewportSize().width - 100 && box.y > 40 && box.y < 120) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  await page.waitForTimeout(800);
}

/** Screenshot of the area spanning `from` to `to` (locators or boxes), padded and optionally widened to fixed x bounds. */
async function cut(name, from, to, { pad = 16, padTop = pad, padBottom = pad, x0, x1 } = {}) {
  const box = async (target) => (typeof target.boundingBox === "function" ? await target.boundingBox() : target);
  const a = await box(from);
  const b = await box(to ?? from);
  const left = x0 ?? Math.min(a.x, b.x) - pad;
  const right = x1 ?? Math.max(a.x + a.width, b.x + b.width) + pad;
  const top = Math.min(a.y, b.y) - padTop;
  const bottom = Math.max(a.y + a.height, b.y + b.height) + padBottom;
  await shot(name, { x: left, y: top, width: right - left, height: bottom - top });
}
async function openChat(title) {
  // A narrower window wraps the chat tighter, so its text comes out larger in the frames.
  await page.setViewportSize({ width: 1250, height: 940 });
  await openBots();
  await press(chat(title), { wait: 2500 });
  await closePanel();
  await page.mouse.move(5, 900);
  await page.waitForTimeout(400);
}
/** The chat column, from the bot list's right edge to the window's. */
const CHAT = { x0: 650, x1: 1240 };

const scenes = {
  async pins() {
    await openBots();
    await page.mouse.move(700, 900);
    await cut("cut-pins", text("Bots"), text("Juno"), { pad: 14, padBottom: 8, x0: 0, x1: 318 });
  },
  async list() {
    await openBots();
    // The proposal scene's chats would crowd the list.
    for (const title of ["Could someone own our finances?", "Can you take over the finances too?"]) {
      if (!(await page.getByRole("button", { name: new RegExp(`^${title.replace("?", "\\?")}, `) }).count())) continue;
      await press(chat(title), { button: "right" });
      await press(text("Archive"), { wait: 1500 });
    }
    await page.mouse.move(1200, 900);
    await page.waitForTimeout(400);
    await cut("cut-list", visible(page.locator('[data-testid^="bot-group-"]').getByRole("button", { name: "Mira", exact: true })), chat("Draft tomorrow's launch post"), { pad: 18, padTop: 10, x0: 322, x1: 640 });
  },
  async brief() {
    await openChat("What's on my plate today?");
    await cut("cut-brief", text("Good morning!", false), text("I'll check back at 15:00 and nudge anyone who's late."), { pad: 22, padBottom: 10, ...CHAT });
  },
  async research() {
    await openChat("Which vector database should we use?");
    await cut("cut-research", text("I compared the three", false), text("I saved this to memory", false), { pad: 22, padBottom: 10, ...CHAT });
  },
  async release() {
    await openChat("How's the v2.4 rollout going?");
    await cut("cut-release", text("Release v2.4"), button("Pause"), { pad: 46, padBottom: 12, ...CHAT });
  },
  async launch() {
    await openChat("Draft tomorrow's launch post");
    await cut("cut-launch", text("Here are two takes", false), text("Want me to schedule them", false), { pad: 22, padBottom: 10, ...CHAT });
  },
  async team() {
    await openBots();
    await press(button("Team map"), { wait: 2500 });
    await cut("cut-team", text("5 bots"), text("Community and launches"), { pad: 50, x0: 660, x1: 1480 });
  },
  /** A fresh, unapplied proposal in Mira's chat (staged once). */
  async proposal() {
    const title = "Could someone own our finances?";
    await openBots();
    if (!(await page.getByRole("button", { name: new RegExp(`^${title.replace("?", "\\?")}, `) }).count())) {
      reply([{ text: "Sure, one moment." }]);
      await newChat("Mira");
      await send(title);
      await page.waitForTimeout(3000);
      const created = await callTool(relayFor(title), "propose_changes", {
        summary: "Add Ledger to the Studio team for invoices and spend",
        changes: [
          { type: "create_bot", name: "Ledger", role: "assistant", title: "Finance and invoices", description: "Chases invoices, tracks spend and flags anything unusual.", avatar: { colour: 0 } },
          { type: "update_team", team: "Studio", add_members: ["Ledger"] },
          { type: "add_routine", bot: "Ledger", name: "Weekly spend report", instructions: "Summarise this week's card spend and invoices against budget.", schedule: { type: "daily", time: "15:00", weekdays: [5] } },
          { type: "add_routine", bot: "Ledger", name: "Overdue invoices", instructions: "Check for overdue invoices and draft polite reminders.", schedule: { type: "daily", time: "10:00", weekdays: [1, 4] } },
        ],
      });
      reply([{ tools: [{ name: "mcp__bots__propose_changes", status: "completed", detail: { type: "unknown", input: {}, output: created } }], text: "I'd bring in a dedicated finance bot. Apply this and Ledger starts with two routines." }]);
      await send("Yes, set that up");
      await see(button("Apply changes", false), 20_000);
      await page.waitForTimeout(1500);
    }
    await openChat(title);
    await cut("cut-proposal", visible(page.getByText("Add Ledger to the Studio team", false)), button("Apply changes", false), { pad: 70, ...CHAT });
  },
  async routines() {
    await openBots();
    await press(button("Bot list options"), { wait: 800 });
    await press(text("Manage routines"), { wait: 3000 });
    await press(visible(page.getByText(/^Mira · /)), { wait: 800 });
    await press(visible(page.getByText(/^Forge · /)), { wait: 1500 });
    await cut("cut-routines", text("Overview"), visible(page.getByText("Deploy alerts", true)), { pad: 30, x0: 548, x1: 1272 });
  },
  /** Team map, chat list and pins with Paseo set to Simplified Chinese; switches back to English after. */
  async zh() {
    /** Settings → General → App language: press the current value, then the option. */
    const language = async (current, option) => {
      await page.goto(`http://${host}/settings`);
      await page.waitForTimeout(2500);
      await press(visible(page.getByText(current, { exact: true })), { wait: 1000 });
      await press(visible(page.getByText(option)), { wait: 2000 });
    };
    await language(/^(English|System)$/, "简体中文 - Simplified Chinese");
    try {
      await page.goto(`http://${host}/`);
      await page.waitForTimeout(2500);
      await press(text("机器人"), { wait: 2500 });
      await page.mouse.move(1200, 900);
      await cut("cut-pins-zh", text("机器人"), text("Juno"), { pad: 14, padBottom: 8, x0: 0, x1: 318 });
      const group = (bot) => visible(page.locator('[data-testid^="bot-group-"]').getByRole("button", { name: bot, exact: true }));
      await cut("cut-list-zh", group("Mira"), text("Draft tomorrow's launch post"), { pad: 18, padTop: 10, x0: 322, x1: 640 });
      const teamMap = page.getByRole("button").filter({ visible: true });
      const boxes = await teamMap.evaluateAll((nodes) => nodes.map((node) => ({ label: node.getAttribute("aria-label"), y: node.getBoundingClientRect().y, x: node.getBoundingClientRect().x })));
      const map = boxes.filter((entry) => entry.y > 880 && entry.x > 540 && entry.x < 580)[0];
      await page.mouse.click(map.x + 16, map.y + 16);
      await page.waitForTimeout(2500);
      await cut("cut-team-zh", visible(page.getByText(/^5 /)), text("Community and launches"), { pad: 50, x0: 660, x1: 1480 });
    } finally {
      await shot("raw-zh");
      await language("简体中文", /^English/);
    }
  },
  async english() {
    await page.goto(`http://${host}/settings`);
    await page.waitForTimeout(2500);
    await press(visible(page.getByText("简体中文", { exact: true })), { wait: 1000 });
    await shot("raw-settings");
    await press(visible(page.getByText(/^English/)), { wait: 2000 });
    console.log((await page.locator("body").innerText()).slice(0, 200));
  },
  async settings() {
    await page.goto(`http://${host}/settings`);
    await page.waitForTimeout(2500);
    await shot("raw-settings");
    console.log((await page.locator("body").innerText()).slice(0, 600));
  },
  /** Full-window shots of bot settings and the library, to find cutout bounds. */
  /** Atlas's settings sections beside its chat. */
  async botsettings() {
    await openBots();
    await press(visible(page.locator('[data-testid^="bot-group-"]').getByRole("button", { name: "Atlas", exact: true })), { button: "right" });
    await press(text("Open bot settings"), { wait: 2500 });
    await page.mouse.click(1201, 90);
    await page.waitForTimeout(1500);
    await page.mouse.move(5, 900);
    await shot("cut-botsettings", { x: 1180, y: 108, width: 320, height: 660 });
  },
  /** The skills and MCP servers library with one server open. */
  async library() {
    await page.setViewportSize({ width: 1150, height: 940 });
    await openBots();
    await press(button("Skills & Tools"), { wait: 2500 });
    await press(text("github"), { wait: 2000 });
    await page.mouse.move(5, 900);
    await shot("cut-library", { x: 322, y: 125, width: 828, height: 736 });
  },
  /** The Composio app catalog, from the Skills & Tools library. */
  async apps() {
    await page.setViewportSize({ width: 1250, height: 940 });
    await openBots();
    await press(button("Skills & Tools"), { wait: 2500 });
    await press(text("Connected apps"), { wait: 3000 });
    await page.mouse.click(614, 499);
    await page.waitForTimeout(10000);
    await page.mouse.move(5, 900);
    // The catalog only: the Gmail page and the account label show the signed-in addresses.
    await shot("cut-apps", { x: 655, y: 55, width: 585, height: 500 });
  },
  async labels() {
    await openBots();
    const names = await page.getByRole("button").filter({ visible: true }).evaluateAll((nodes) => nodes.map((node) => `${node.getAttribute("aria-label") ?? node.textContent?.slice(0, 40)} @${Math.round(node.getBoundingClientRect().x)},${Math.round(node.getBoundingClientRect().y)}`));
    console.log(names.join("\n"));
  },
  /** Each bot's blob as an SVG file for the hero art, traced from the layers the app drew. */
  async avatars() {
    await openBots();
    for (const bot of ["Mira", "Atlas", "Juno", "Forge", "Pixel"]) {
      const group = page.locator('[data-testid^="bot-group-"]').filter({ has: page.getByRole("button", { name: bot, exact: true }) }).first();
      const svg = await group.evaluate((root) => {
        // The avatar: the first square box whose children are all absolutely placed layers.
        const frame = [...root.querySelectorAll("div")].find((node) => { const box = node.getBoundingClientRect(); return node.children.length >= 6 && box.width > 0 && Math.abs(box.width - box.height) < 1 && [...node.children].every((child) => child.tagName === "DIV" && getComputedStyle(child).position === "absolute" && child.children.length === 0); });
        if (!frame) throw new Error("no blob avatar");
        const size = frame.getBoundingClientRect().width;
        const rects = [...frame.children].map((child) => {
          const style = getComputedStyle(child);
          const [x, y, w, h] = [style.left, style.top, style.width, style.height].map(parseFloat);
          const matrix = new DOMMatrix(style.transform === "none" ? undefined : style.transform);
          const angle = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
          const r = Math.min(parseFloat(style.borderTopLeftRadius) || 0, w / 2, h / 2);
          return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${style.backgroundColor}" opacity="${style.opacity}" transform="rotate(${angle} ${x + w / 2} ${y + h / 2})"/>`;
        });
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${rects.join("")}</svg>`;
      });
      fs.writeFileSync(path.join(out, `avatar-${bot.toLowerCase()}.svg`), svg);
    }
  },
};

const wanted = process.argv.slice(2);
try {
  for (const name of wanted.length ? wanted : Object.keys(scenes).filter((name) => !["labels", "apps"].includes(name))) {
    process.stdout.write(`- ${name} … `);
    await page.setViewportSize({ width: 1500, height: 940 });
    await scenes[name]();
    console.log("ok");
  }
} catch (error) {
  await shot("failure").catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  await context.close();
}
