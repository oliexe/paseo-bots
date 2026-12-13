// Composes the listing images from the cutouts promo-shoot.mjs saved: 3840×2160 frames in
// ../assets/promo (Simplified Chinese ones in ../assets/promo/zh-CN) and the 512×512 icon.
// The look follows paseo.sh: its dark palette, Plus Jakarta Sans and Geist, hairline rules with
// crosshairs, and app windows; the bots' own pixel faces add the character.
// Usage: node promo-compose.mjs [frame ...]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const raw = path.join(here, "out-promo");
const work = path.join(raw, "frames");
const assets = path.resolve(here, "..", "assets");
fs.mkdirSync(work, { recursive: true });

// paseo.sh's palette.
const BG = "#101615";
const SURFACE = "#181b1a";
const TEXT = "#fafafa";
const MUTED = "#8f9493";
const LINE = "rgba(255,255,255,0.09)";
const ACCENT = { green: "108,177,123", blue: "92,170,246", purple: "163,146,213", coral: "216,132,123", amber: "192,150,100", teal: "108,172,171" };

const img = (file) => pathToFileURL(path.join(raw, file)).href;
const svgOf = (bot) => fs.readFileSync(path.join(raw, `avatar-${bot}.svg`), "utf8").replace("<svg ", '<svg shape-rendering="crispEdges" ');
const face = (bot, size, radius = "50%") => `<span class="face" style="width:${size}px;height:${size}px;border-radius:${radius}">${svgOf(bot).replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`)}</span>`;
/** A bot's face floating over the scene, like a character peeking in. */
const floater = (bot, size, x, y, rotate) => `<div class="floater" style="left:${x}px;top:${y}px;transform:rotate(${rotate}deg)">${face(bot, size, "30%")}</div>`;

// ---------------------------------------------------------------- icon

const ROBOT = [
  "       AA       ",
  "       AA       ",
  "        W       ",
  "   WWWWWWWWWW   ",
  "  WWWWWWWWWWWW  ",
  " SWWWWWWWWWWWWS ",
  " SWWEEWWWWEEWWS ",
  " SWWEEWWWWEEWWS ",
  " SWWWWWWWWWWWWS ",
  "  WCWWMWWMWWCW  ",
  "  WWWWWMMWWWWW  ",
  "  WWWWWWWWWWWW  ",
  "   WWWWWWWWWW   ",
];
function robot(cell) {
  const palette = { W: TEXT, E: BG, M: BG, C: `rgb(${ACCENT.coral})`, A: `rgb(${ACCENT.green})`, S: "#5a605e" };
  const rects = [];
  ROBOT.forEach((row, y) => [...row].forEach((key, x) => {
    if (palette[key]) rects.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${palette[key]}"/>`);
  }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 13" width="${16 * cell}" height="${13 * cell}" shape-rendering="crispEdges">${rects.join("")}</svg>`;
}
const iconTile = (size) => `<span class="tile" style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.24)}px">${robot(Math.round(size / 22))}</span>`;

// ---------------------------------------------------------------- shell

const FONTS = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600&family=Geist:wght@400;500&family=Geist+Mono:wght@400;500&display=block";

const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1920px; height: 1080px; overflow: hidden; background: ${BG}; }
  body { font-family: Geist, -apple-system, "PingFang SC", sans-serif; color: ${TEXT}; position: relative; -webkit-font-smoothing: antialiased; }
  .glow { position: absolute; border-radius: 50%; filter: blur(140px); pointer-events: none; }
  .rule { position: absolute; left: 120px; right: 120px; height: 1px; background: ${LINE}; }
  .rule::before { content: ""; position: absolute; left: 0; top: -1px; width: 28px; height: 3px; background: ${TEXT}; }
  .rail { position: absolute; top: 0; bottom: 0; width: 1px; background: rgba(255,255,255,0.05); }
  .cross { position: absolute; width: 17px; height: 17px; margin: -8px 0 0 -8px; }
  .cross::before, .cross::after { content: ""; position: absolute; background: rgba(255,255,255,0.3); }
  .cross::before { left: 8px; top: 0; width: 1px; height: 17px; } .cross::after { top: 8px; left: 0; height: 1px; width: 17px; }
  .brand { position: absolute; left: 120px; top: 46px; display: flex; align-items: center; gap: 16px; font: 600 32px/1 "Plus Jakarta Sans", sans-serif; letter-spacing: -0.4px; }
  .tile { display: inline-flex; align-items: center; justify-content: center; background: ${SURFACE}; border: 1px solid rgba(255,255,255,0.14); flex: none; }
  .tile svg { margin-top: 6%; }
  .label { display: flex; align-items: center; gap: 18px; font: 500 26px/1 "Geist Mono", "PingFang SC", monospace; letter-spacing: 0.14em; text-transform: uppercase; }
  .label span { width: 2px; height: 28px; background: rgba(255,255,255,0.2); }
  .label em { font: 400 28px/1 Geist, "PingFang SC", sans-serif; letter-spacing: 0; text-transform: none; font-style: normal; color: ${MUTED}; }
  h1 { font: 600 112px/1.0 "Plus Jakarta Sans", "PingFang SC", sans-serif; letter-spacing: -0.045em; color: ${TEXT}; }
  .lede { font: 400 38px/1.4 Geist, "PingFang SC", sans-serif; color: ${MUTED}; }
  .lede b { color: ${TEXT}; font-weight: 500; }
  .window { position: absolute; border-radius: 20px; overflow: hidden; border: 1px solid rgba(255,255,255,0.13); box-shadow: 0 60px 160px rgba(0,0,0,0.65); }
  .bar { height: 60px; display: flex; align-items: center; gap: 9px; padding: 0 20px; background: ${SURFACE}; border-bottom: 1px solid rgba(255,255,255,0.07); position: relative; }
  .bar i { width: 13px; height: 13px; border-radius: 50%; display: block; }
  .bar .chip { position: absolute; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; padding: 8px 20px 8px 8px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.03); font: 500 24px/1 Geist, "PingFang SC", sans-serif; white-space: nowrap; }
  .bar .chip em { font-style: normal; color: ${MUTED}; font-weight: 400; }
  .window .body img { display: block; width: 100%; }
  .face { display: inline-block; overflow: hidden; flex: none; line-height: 0; }
  .face svg { display: block; }
  .floater { position: absolute; filter: drop-shadow(0 24px 40px rgba(0,0,0,0.55)); }
  .callout { position: absolute; display: flex; align-items: center; gap: 14px; padding: 16px 28px; border-radius: 999px; background: ${TEXT}; color: ${BG}; font: 600 30px/1 Geist, "PingFang SC", sans-serif; white-space: nowrap; box-shadow: 0 14px 40px rgba(0,0,0,0.45); }
  .callout b { width: 12px; height: 12px; border-radius: 50%; display: block; }
`;

function shell(accent, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${FONTS}"><style>${CSS}</style></head><body>
    <div class="glow" style="left:900px;top:200px;width:1100px;height:900px;background:rgba(${accent},0.16)"></div>
    <div class="rail" style="left:120px"></div><div class="rail" style="left:1800px"></div>
    <div class="rule" style="top:130px"></div>
    <div class="cross" style="left:120px;top:130px"></div><div class="cross" style="left:1800px;top:130px"></div>
    <div class="brand">${iconTile(52)}<span>Paseo Bots</span></div>
    ${body}</body></html>`;
}

/** Label, headline and lede stacked in the left column. */
function header({ label, note, title, lede, top = 200, width = 730 }) {
  return `<div style="position:absolute;left:120px;top:${top}px;width:${width}px">
      <div class="label" style="color:${TEXT}">${label}</div>
      <h1 style="margin-top:34px;font-size:100px">${title}</h1>
      <div class="lede" style="margin-top:40px;font-size:36px">${lede}</div>
      ${note ? `<div class="label" style="margin-top:44px"><em>${note}</em></div>` : ""}</div>`;
}

/** Headline on the left, lede on the right, for frames that fill the width below. */
function wideHeader({ label, title, lede, top = 180 }) {
  return `<div style="position:absolute;left:120px;top:${top}px;width:1000px">
      <div class="label">${label}</div>
      <h1 style="margin-top:30px;font-size:100px">${title}</h1></div>
    <div class="lede" style="position:absolute;left:1150px;top:${top + 64}px;width:650px">${lede}</div>`;
}

/** Size and corner colour of each cutout, measured before the frames are built. */
const META = {};
const PAD = 28;
const BAR = 60;

/** An app window holding a cutout, fitted to maxW × maxH around cx; it may run off the bottom edge. */
function windowBox(file, { cx = 960, left: anchor, top, maxW, maxH, chip = "", cropTop = 0 }) {
  const { width, height: full, color } = META[file];
  const skip = Math.round(full * cropTop);
  const height = full - skip;
  const scale = Math.min((maxW - PAD * 2) / width, (maxH - BAR - PAD * 2) / height);
  const w = Math.round(width * scale) + PAD * 2;
  const h = Math.round(height * scale) + PAD * 2 + BAR;
  const left = anchor ?? Math.round(cx - w / 2);
  const html = `<div class="window" style="left:${left}px;top:${top}px;width:${w}px;background:${color}">
    <div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i>${chip ? `<span class="chip">${chip}</span>` : ""}</div>
    <div class="body" style="padding:${PAD}px ${PAD}px ${PAD + 40}px"><div style="height:${Math.round(height * scale)}px;overflow:hidden"><img src="${img(file)}" style="margin-top:${-Math.round(skip * scale)}px"></div></div></div>`;
  return { html, left, top, width: w, height: h, scale, at: (x, y) => [left + PAD + x * scale, top + BAR + PAD + (y - skip) * scale] };
}
const chip = (bot, name, title) => `${face(bot, 26)}<span>${name}${title ? ` <em>· ${title}</em>` : ""}</span>`;
const callout = (text, accent, x, y) => `<div class="callout" style="left:${x}px;top:${y}px"><b style="background:rgb(${accent})"></b>${text}</div>`;

/** The common feature frame: header, then a window rising from the bottom, with faces peeking in. */
function feature({ accent, label, note, title, lede, shot, window: options, extras = () => "" }) {
  // The text owns the left column; the window always starts at the same x and may run off the edges.
  const { chip, cropTop, maxH = 880 } = options ?? {};
  const fit = windowBox(shot, { left: 890, top: 0, maxW: 960, maxH, chip, cropTop });
  const box = windowBox(shot, { left: 890, top: Math.max(170, Math.round((1080 - fit.height) / 2 + 50)), maxW: 960, maxH, chip, cropTop });
  return shell(accent, `${header({ label, note, title, lede })}${box.html}${extras(box)}`);
}

// ---------------------------------------------------------------- frames

const CREW = [
  ["mira", "Mira", "Chief of Staff", 200, -6, 0],
  ["atlas", "Atlas", "Research", 170, 5, 30],
  ["juno", "Juno", "Inbox", 186, -3, 10],
  ["forge", "Forge", "Releases", 176, 6, 24],
  ["pixel", "Pixel", "Community", 194, -5, 4],
];

function crewFrame({ label, note, title, lede, names = (name) => name, roles = (role) => role }) {
  const cast = CREW.map(([bot, name, role, size, rotate, drop]) => `
    <div style="display:flex;flex-direction:column;align-items:center;gap:18px;margin-top:${drop}px">
      <div style="transform:rotate(${rotate}deg);filter:drop-shadow(0 28px 44px rgba(0,0,0,0.6))">${face(bot, size, "30%")}</div>
      <div style="text-align:center"><div style="font:600 42px/1.1 'Plus Jakarta Sans',sans-serif;letter-spacing:-0.8px">${names(name)}</div>
      <div style="font:400 28px/1.3 Geist,'PingFang SC',sans-serif;color:${MUTED};margin-top:8px">${roles(role)}</div></div>
    </div>`).join("");
  return shell(ACCENT.green, `${wideHeader({ label, title, lede, top: 180 })}
    <div style="position:absolute;left:120px;right:120px;top:600px;display:flex;justify-content:space-between;align-items:flex-start;padding:0 40px">${cast}</div>`);
}

const FEATURES = [
  ["green", "Bots", "Instructions, model and a face"],
  ["blue", "Memory", "Remembers what matters"],
  ["amber", "Routines", "Schedules, intervals, webhooks"],
  ["coral", "Teams", "A lead hands out the work"],
  ["purple", "Skills & tools", "One library, on per bot"],
  ["teal", "/learn", "Turns a task into a skill"],
  ["blue", "Connected apps", "Gmail, Slack, Notion and more"],
  ["green", "Paseo tools", "Agents, workspaces, browser"],
  ["purple", "Live cards", "Metrics, tables and buttons"],
  ["amber", "Interactive chat", "Drafts, forms and choices"],
  ["teal", "Sidebar pins", "Live status next to your work"],
  ["coral", "Notifications", "Know when a reply lands"],
];

function featuresFrame({ label, title, lede, items = FEATURES }) {
  const tiles = items.map(([accent, name, line]) => `
    <div style="padding:24px 30px;border-radius:22px;background:${SURFACE};border:1px solid rgba(255,255,255,0.09);position:relative;overflow:hidden">
      <div style="position:absolute;left:0;top:0;bottom:0;width:6px;background:rgb(${ACCENT[accent]})"></div>
      <div style="font:600 42px/1.05 'Plus Jakarta Sans','PingFang SC',sans-serif;letter-spacing:-1px">${name}</div>
      <div style="font:400 27px/1.3 Geist,'PingFang SC',sans-serif;color:${MUTED};margin-top:14px">${line}</div></div>`).join("");
  return shell(ACCENT.purple, `${wideHeader({ label, title, lede, top: 160 })}
    <div style="position:absolute;left:120px;right:120px;top:490px;display:grid;grid-template-columns:repeat(4,1fr);gap:20px">${tiles}</div>`);
}

const FRAMES = {
  "01-crew": () => crewFrame({
    label: "Paseo Bots", note: "A plugin for Paseo",
    title: "Your own crew<br>of bots, in Paseo.",
    lede: "<b>Each bot has its own job,</b> memory, routines, skills and tools. Chat with them, pin them, and let them work on a schedule.",
  }),

  "02-features": () => featuresFrame({
    label: "Everything included",
    title: "Everything a bot<br>needs to work.",
    lede: "<b>One plugin, no extra services.</b> Set bots up once, then chat, schedule and hand work around.",
  }),

  "03-sidebar": () => feature({
    accent: ACCENT.green, label: "Sidebar", note: "Always one click away",
    title: "Pin bots to<br>Paseo's sidebar.",
    lede: "<b>Your favourite bots sit next to your workspaces,</b> with their face and live status.",
    shot: "cut-pins.png", window: {},
    extras: (box) => `${floater("mira", 150, 130, 800, -6)}${floater("atlas", 124, 330, 830, 6)}${floater("juno", 136, 510, 805, -3)}`,
  }),

  "04-settings": () => feature({
    accent: ACCENT.blue, label: "Bot settings", note: "Atlas, research with sources",
    title: "Set up each<br>bot your<br>own way.",
    lede: "<b>A face, a job and its own soul.</b> Pick the agent and model, what it may touch, and how it asks first.",
    shot: "cut-botsettings.png", window: { chip: chip("atlas", "Atlas", "") },
    extras: (box) => [["Face, name and blurb", 363, ACCENT.green], ["Skills and memory", 756, ACCENT.purple], ["Its own routines", 1149, ACCENT.amber], ["Any agent and model", 1452, ACCENT.blue]]
      .map(([label, y, accent]) => callout(label, accent, box.left + box.width + 36, box.at(0, y)[1] - 30)).join("") + floater("atlas", 200, box.left + box.width + 380, box.top - 20, 7),
  }),

  "05-brief": () => feature({
    accent: ACCENT.amber, label: "Chat", note: "Mira, Chief of Staff",
    title: "Ask once, get<br>the whole picture.",
    lede: "<b>A Chief of Staff pulls the crew's work together</b> into one short brief, and follows up when someone is late.",
    shot: "cut-brief.png", window: { maxW: 1300, chip: chip("mira", "Mira", "Chief of Staff") },
    extras: (box) => `${floater("mira", 128, box.left + box.width - 84, box.top - 74, 8)}`,
  }),

  "06-research": () => feature({
    accent: ACCENT.blue, label: "Memory", note: "Atlas, research with sources",
    title: "Answers with sources,<br>remembered.",
    lede: "<b>Bots compare the options and cite what they found.</b> What matters goes into their memory for next time.",
    shot: "cut-research.png", window: { maxW: 1400, chip: chip("atlas", "Atlas", "Research with sources") },
    extras: (box) => `${floater("atlas", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("Saved to memory", ACCENT.blue, box.left + box.width - 360, box.at(0, META["cut-research.png"].height - 92)[1])}`,
  }),

  "07-cards": () => feature({
    accent: ACCENT.purple, label: "Generative UI", note: "Forge, releases and on-call",
    title: "Live cards,<br>not walls of text.",
    lede: "<b>Replies can carry metrics, tables and progress,</b> with buttons that answer back for you.",
    shot: "cut-release.png", window: { maxW: 1300, chip: chip("forge", "Forge", "Releases and on-call") },
    extras: (box) => `${floater("forge", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("Buttons reply for you", ACCENT.purple, box.at(980, 0)[0], box.at(0, META["cut-release.png"].height - 150)[1])}`,
  }),

  "08-skills": () => feature({
    accent: ACCENT.purple, label: "Skills & tools", note: "One library for every bot",
    title: "One library of<br>skills and tools.",
    lede: "<b>Add skills and MCP servers once,</b> then switch them on per bot. Import from GitHub, Claude Code or Cursor.",
    shot: "cut-library.png", window: { chip: chip("forge", "Skills & Tools", "") },
    extras: (box) => `${floater("forge", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("On for Forge →", ACCENT.green, box.left - 300, box.at(0, 1926)[1] - 32)}`,
  }),

  "09-team": () => feature({
    accent: ACCENT.coral, label: "Teams", note: "Studio, five bots",
    title: "Teams with a<br>Chief of Staff.",
    lede: "<b>Group bots into teams.</b> The lead hands each task to the right teammate and keeps you in the loop.",
    shot: "cut-team.png", window: { maxW: 1240, chip: chip("mira", "Studio", "Team map") },
    extras: (box) => `${floater("pixel", 118, box.left + box.width - 84, box.top - 74, 8)}${floater("juno", 96, box.left + box.width - 190, box.top - 56, -6)}`,
  }),

  "10-approve": () => feature({
    accent: ACCENT.teal, label: "Proposals", note: "Nothing changes without you",
    title: "Bots propose,<br>you approve.",
    lede: "<b>Ask a bot to change your setup.</b> New bots, teams and routines arrive as one card to confirm.",
    shot: "cut-proposal.png", window: { maxW: 1320, chip: chip("mira", "Mira", "Chief of Staff") },
    extras: (box) => `${floater("mira", 124, box.left + box.width - 84, box.top - 74, 8)}`,
  }),

  "11-routines": () => feature({
    accent: ACCENT.amber, label: "Routines", note: "Forge, two routines",
    title: "Work that runs<br>on its own.",
    lede: "<b>Routines run on a schedule, an interval, or a webhook,</b> and the bot reports back in a chat.",
    shot: "cut-routines.png", window: { maxW: 1180, chip: chip("forge", "Forge", "Routines") },
    extras: (box) => `${floater("forge", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("Starts on a webhook", ACCENT.amber, box.at(900, 0)[0], box.at(0, META["cut-routines.png"].height - 92)[1])}`,
  }),

  "12-chats": () => feature({
    accent: ACCENT.green, label: "Chats", note: "Live status for every bot",
    title: "Every chat,<br>at a glance.",
    lede: "<b>Each bot keeps its own chats.</b> A dot shows who is working and who has news for you.",
    shot: "cut-list.png", window: { cropTop: 0.43 },
    extras: (box) => `${callout("New reply", ACCENT.green, box.left - 250, box.at(0, META["cut-list.png"].height - 222)[1] - 30)}${floater("pixel", 150, 130, 820, -6)}${floater("forge", 124, 330, 850, 6)}`,
  }),

  // Simplified Chinese, for translations.zh-CN.media.
  "zh-01-crew": () => crewFrame({
    label: "机器人", note: "Paseo 插件",
    title: "你的机器人团队，<br>就在 Paseo 里。",
    lede: "<b>每个机器人都有自己的工作，</b>以及记忆、例行任务、技能和工具。和它们聊天、固定它们，或让它们按计划工作。",
    roles: (role) => ({ "Chief of Staff": "幕僚长", Research: "研究", Inbox: "收件箱", Releases: "发布", Community: "社区" })[role],
  }),
  "zh-02-sidebar": () => feature({
    accent: ACCENT.green, label: "侧边栏", note: "一键即达",
    title: "把机器人固定到<br>Paseo 侧边栏。",
    lede: "<b>常用的机器人就在工作区旁边，</b>头像和实时状态一目了然。",
    shot: "cut-pins-zh.png", window: {},
    extras: (box) => `${floater("mira", 150, 130, 800, -6)}${floater("atlas", 124, 330, 830, 6)}${floater("juno", 136, 510, 805, -3)}`,
  }),
  "zh-03-team": () => feature({
    accent: ACCENT.coral, label: "团队", note: "Studio，五个机器人",
    title: "由幕僚长<br>带领的团队。",
    lede: "<b>把机器人编成团队。</b>负责人把每项任务交给合适的队友，并随时告诉你进展。",
    shot: "cut-team-zh.png", window: { maxW: 1240, chip: chip("mira", "Studio", "团队图") },
    extras: (box) => `${floater("pixel", 118, box.left + box.width - 84, box.top - 74, 8)}${floater("juno", 96, box.left + box.width - 190, box.top - 56, -6)}`,
  }),
  "zh-04-chats": () => feature({
    accent: ACCENT.green, label: "聊天", note: "每个机器人的实时状态",
    title: "所有聊天，<br>一目了然。",
    lede: "<b>每个机器人都有自己的聊天。</b>圆点显示谁在工作、谁有新消息。",
    shot: "cut-list-zh.png", window: { cropTop: 0.43 },
    extras: (box) => `${floater("pixel", 150, 130, 820, -6)}${floater("forge", 124, 330, 850, 6)}`,
  }),
};

const ICON = () => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}
  html, body { width: 512px; height: 512px; background: transparent; }
  .tile { position: absolute; left: 16px; top: 16px; border-color: rgba(255,255,255,0.16); }</style></head>
  <body>${iconTile(480)}</body></html>`;

// ---------------------------------------------------------------- render

const wanted = process.argv.slice(2);
if (!wanted.length) {
  fs.rmSync(path.join(assets, "promo"), { recursive: true, force: true });
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  for (const file of fs.readdirSync(raw).filter((name) => name.startsWith("cut-"))) {
    await page.goto(img(file));
    META[file] = await page.evaluate(() => {
      const image = document.querySelector("img");
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const [r, g, b] = context.getImageData(3, 3, 1, 1).data;
      return { width: image.naturalWidth, height: image.naturalHeight, color: `rgb(${r},${g},${b})` };
    });
  }
  for (const [name, build] of Object.entries(FRAMES).filter(([name]) => !wanted.length || wanted.includes(name))) {
    const file = path.join(work, `${name}.html`);
    fs.writeFileSync(file, build());
    await page.goto(pathToFileURL(file).href, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const target = name.startsWith("zh-") ? path.join(assets, "promo", "zh-CN", `${name.slice(3)}.png`) : path.join(assets, "promo", `${name}.png`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await page.screenshot({ path: target });
    console.log(`- ${name}`);
  }
  if (!wanted.length || wanted.includes("icon")) {
    const iconPage = await (await browser.newContext({ viewport: { width: 512, height: 512 } })).newPage();
    const file = path.join(work, "icon.html");
    fs.writeFileSync(file, ICON());
    await iconPage.goto(pathToFileURL(file).href);
    await iconPage.screenshot({ path: path.join(assets, "icon.png"), omitBackground: true });
    console.log("- icon");
  }
} finally {
  await browser.close();
}
