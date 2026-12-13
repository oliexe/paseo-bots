// Composes the listing images from the cutouts promo-shoot.mjs saved: 3840×2160 frames in
// ../assets/promo (Simplified Chinese ones in ../assets/promo/zh-CN) and the 512×512 icon.
// The look follows paseo.sh: its dark palette, Plus Jakarta Sans and Geist, hairline rules with
// crosshairs, and app windows; the bots' own pixel faces add the character.
// Usage: node promo-compose.mjs [frame ...]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";
import { chromium } from "playwright";

// The plugin's TypeScript imports drop the extension; resolve them to .ts so the avatar
// generators can be imported straight from ../shared (Node strips the types).
registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (error) {
      if (specifier.startsWith(".") && !path.extname(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});
const { FRAMELESS } = await import("../shared/blob-avatar.ts");
const { rng } = await import("../shared/pixel.ts");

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
const svgOf = (bot) => fs.readFileSync(path.join(raw, `avatar-${bot}.svg`), "utf8");
// Blobs are their own silhouette, so nothing clips them.
const face = (bot, size) => `<span class="face" style="width:${size}px;height:${size}px">${svgOf(bot).replace(/width="[\d.]+" height="[\d.]+"/, `width="${size}" height="${size}"`)}</span>`;
/** A bot's face floating over the scene, like a character peeking in. */
/** Floaters are drawn this much bigger than their nominal size, so the crew carries the frame. */
const FLOAT = 1.7;
const floater = (bot, size, x, y, rotate) => { const big = Math.round(size * FLOAT); return `<div class="floater" style="left:${x - (big - size) / 2}px;top:${y - (big - size) / 2}px;transform:rotate(${rotate}deg)">${face(bot, big)}</div>`; };

// ---------------------------------------------------------------- icon

/** Lucide's Bot glyph (ISC), the icon of the plugin's sidebar row, on a slate squircle; ids are per size so several can share a page. */
function iconSvg(size) {
  const id = `i${size}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">
    <defs><linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#55657a"/><stop offset="1" stop-color="#2a333f"/></linearGradient>
    <linearGradient id="${id}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <rect width="512" height="512" rx="116" fill="url(#${id}s)"/><rect width="512" height="512" rx="116" fill="url(#${id}h)"/>
    <rect x="1.5" y="1.5" width="509" height="509" rx="115" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="3"/>
    <g transform="translate(88 88) scale(14)" fill="none" stroke="#f4f6f5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></g></svg>`;
}
/** Paseo's butterfly mark (getpaseo/paseo assets/brand/marks/paseo-white.svg), paired with "Bots" like Paseo's own "Hub" lockup. */
const PASEO_MARK = fs.readFileSync(path.join(here, "brand", "paseo-mark-white.svg"), "utf8").replace(/width="700" height="700"/, 'width="58" height="58"');
const iconTile = (size) => `<span class="tile" style="width:${size}px;height:${size}px">${iconSvg(size)}</span>`;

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
  .brand { position: absolute; left: 112px; top: 42px; display: flex; align-items: center; gap: 8px; font: 600 36px/1 "Plus Jakarta Sans", sans-serif; letter-spacing: -0.5px; }
  .brand svg { display: block; }
  .tile { display: inline-flex; flex: none; }
  .label { display: flex; align-items: center; gap: 18px; font: 500 26px/1 "Geist Mono", "PingFang SC", monospace; letter-spacing: 0.14em; text-transform: uppercase; }
  .label span { width: 2px; height: 28px; background: rgba(255,255,255,0.2); }
  .label em { font: 400 28px/1 Geist, "PingFang SC", sans-serif; letter-spacing: 0; text-transform: none; font-style: normal; color: ${MUTED}; }
  h1 { font: 600 112px/1.0 "Plus Jakarta Sans", "PingFang SC", sans-serif; letter-spacing: -0.045em; color: ${TEXT}; }
  .tagline { font: 600 60px/1.05 "Plus Jakarta Sans", "PingFang SC", sans-serif; letter-spacing: -0.035em; }
  .lede { font: 400 38px/1.4 Geist, "PingFang SC", sans-serif; color: ${MUTED}; }
  .lede b { color: ${TEXT}; font-weight: 500; }
  .window { position: absolute; border-radius: 20px; overflow: hidden; border: 1px solid rgba(255,255,255,0.13); box-shadow: 0 60px 160px rgba(0,0,0,0.65); }
  .bar { height: 60px; display: flex; align-items: center; gap: 9px; padding: 0 20px; background: ${SURFACE}; border-bottom: 1px solid rgba(255,255,255,0.07); position: relative; }
  .bar i { width: 13px; height: 13px; border-radius: 50%; display: block; }
  .bar .chip { position: absolute; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; padding: 8px 20px 8px 8px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.03); font: 500 24px/1 Geist, "PingFang SC", sans-serif; white-space: nowrap; }
  .bar .chip em { font-style: normal; color: ${MUTED}; font-weight: 400; }
  .window .body img { display: block; width: 100%; }
  .face { display: inline-block; flex: none; line-height: 0; }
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
    <div class="brand">${PASEO_MARK}<span>Bots</span></div>
    ${body}</body></html>`;
}

/** Label, a long headline and a short, big tagline in the frame's accent, stacked in the left column. */
function header({ label, title, lede, accent = ACCENT.green, top = 190, width = 740 }) {
  return `<div style="position:absolute;left:120px;top:${top}px;width:${width}px">
      <div class="label" style="color:${TEXT}">${label}</div>
      <h1 style="margin-top:34px;font-size:84px;line-height:1.04">${title}</h1>
      <div class="tagline" style="margin-top:40px;color:rgb(${accent})">${lede}</div></div>`;
}

/** A long headline across the top with the tagline under it, for frames that fill the width below. */
function wideHeader({ label, title, lede, accent = ACCENT.green, top = 170 }) {
  return `<div style="position:absolute;left:120px;top:${top}px;width:1500px">
      <div class="label">${label}</div>
      <h1 style="margin-top:28px;font-size:84px;line-height:1.04;max-width:1400px">${title}</h1>
      <div class="tagline" style="margin-top:26px;color:rgb(${accent})">${lede}</div></div>`;
}

/** Size and corner colour of each cutout, measured before the frames are built. */
const META = {};
const PAD = 28;
const BAR = 60;

/** An app window holding a cutout, fitted to maxW × maxH around cx; it may run off the bottom edge. */
function windowBox(file, { cx = 960, left: anchor, top, maxW, maxH, chip = "", cropTop = 0, cropBottom = 0 }) {
  const { width, height: full, color } = META[file];
  const skip = Math.round(full * cropTop);
  const height = full - skip - Math.round(full * cropBottom);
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
  const { chip, cropTop, cropBottom, maxH = 880 } = options ?? {};
  const fit = windowBox(shot, { left: 890, top: 0, maxW: 960, maxH, chip, cropTop, cropBottom });
  const box = windowBox(shot, { left: 890, top: Math.max(170, Math.round((1080 - fit.height) / 2 + 50)), maxW: 960, maxH, chip, cropTop, cropBottom });
  return shell(accent, `${header({ label, title, lede, accent })}${box.html}${extras(box)}`);
}

// ---------------------------------------------------------------- frames

/** One avatar from the plugin's generators as an inline SVG. */
function drawing(style, seed, palette, size) {
  const rects = FRAMELESS[style](seed, palette).layers.map((l) => {
    const r = Math.min(l.radius, l.width / 2, l.height / 2);
    return `<rect x="${l.x}" y="${l.y}" width="${l.width}" height="${l.height}" rx="${r}" fill="${l.color}" opacity="${l.opacity ?? 1}" transform="rotate(${l.rotation ?? 0} ${l.x + l.width / 2} ${l.y + l.height / 2})"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">${rects.join("")}</svg>`;
}

/**
 * A swarm of bots in every blob style floating around a clearing for the headline: small, soft
 * ones far back, big ones up front with shadows. Seeded, so every run lays out the same swarm.
 */
function swarm() {
  const next = rng("paseo-bots-swarm-3");
  const styles = ["blob", "blob", "blob", "sprout", "gem", "jelly", "visor", "patch"];
  const palettes = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11];
  const clear = { x: 960, y: 560, rx: 700, ry: 270 };
  const placed = [];
  const tiers = [
    { count: 9, min: 150, max: 205, depth: "front" },
    { count: 26, min: 92, max: 140, depth: "mid" },
    { count: 46, min: 48, max: 80, depth: "back" },
  ];
  for (const tier of tiers) {
    for (let made = 0, tries = 0; made < tier.count && tries < 6000; tries++) {
      const size = tier.min + next() * (tier.max - tier.min);
      const x = -size * 0.3 + next() * (1920 + size * 0.6);
      const y = 150 + next() * (1080 - 150 + size * 0.3) - size / 2;
      const cx = x + size / 2, cy = y + size / 2;
      const inClearing = ((cx - clear.x) / (clear.rx + size * 0.35)) ** 2 + ((cy - clear.y) / (clear.ry + size * 0.35)) ** 2 < 1;
      if (inClearing) continue;
      if (placed.some((p) => Math.hypot(p.cx - cx, p.cy - cy) < (p.size + size) * (p.depth === tier.depth ? 0.52 : 0.36))) continue;
      placed.push({ x, y, cx, cy, size, depth: tier.depth, rotate: Math.round((next() - 0.5) * 30), style: styles[Math.floor(next() * styles.length)], palette: palettes[Math.floor(next() * palettes.length)], seed: `swarm-${tier.depth}-${made}` });
      made++;
    }
  }
  const look = {
    back: "opacity:0.42;filter:blur(1.6px)",
    mid: "opacity:0.8;filter:drop-shadow(0 14px 22px rgba(0,0,0,0.45))",
    front: "filter:drop-shadow(0 26px 40px rgba(0,0,0,0.6))",
  };
  return ["back", "mid", "front"].flatMap((depth) => placed.filter((p) => p.depth === depth)).map((p) =>
    `<div style="position:absolute;left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;transform:rotate(${p.rotate}deg);${look[p.depth]}">${drawing(p.style, p.seed, p.palette, Math.round(p.size))}</div>`).join("");
}

function crewFrame({ label, title, lede }) {
  return shell(ACCENT.green, `${swarm()}
    <div style="position:absolute;left:260px;top:330px;width:1400px;height:460px;border-radius:50%;background:radial-gradient(closest-side, ${BG} 55%, rgba(16,22,21,0.85) 75%, rgba(16,22,21,0))"></div>
    <div style="position:absolute;left:0;right:0;top:360px;text-align:center">
      <div class="brand" style="position:static;justify-content:center;gap:10px;font-size:54px;letter-spacing:-0.8px">${PASEO_MARK.replace('width="58" height="58"', 'width="86" height="86"')}<span>Bots</span></div>
      <h1 style="margin:28px auto 0;font-size:92px;line-height:1.04;max-width:1300px">${title}</h1>
      <div class="tagline" style="margin-top:26px;color:rgb(${ACCENT.green})">${lede}</div>
    </div>`);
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
    <div style="padding:20px 28px;border-radius:20px;background:${SURFACE};border:1px solid rgba(255,255,255,0.09);position:relative;overflow:hidden">
      <div style="position:absolute;left:0;top:0;bottom:0;width:6px;background:rgb(${ACCENT[accent]})"></div>
      <div style="font:600 38px/1.05 'Plus Jakarta Sans','PingFang SC',sans-serif;letter-spacing:-1px">${name}</div>
      <div style="font:400 24px/1.3 Geist,'PingFang SC',sans-serif;color:${MUTED};margin-top:10px">${line}</div></div>`).join("");
  return shell(ACCENT.purple, `${wideHeader({ label, title, lede, accent: ACCENT.purple, top: 160 })}
    <div style="position:absolute;left:120px;right:120px;top:560px;display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${tiles}</div>`);
}

const FRAMES = {
  "01-crew": () => crewFrame({
    label: "Paseo Bots", note: "A plugin for Paseo",
    title: "A whole crew of AI bots, working for you inside Paseo.",
    lede: "Hire them in seconds.",
  }),

  "02-features": () => featuresFrame({
    label: "Everything included",
    title: "Everything a bot needs to actually get work done.",
    lede: "One plugin.",
  }),

  "03-sidebar": () => feature({
    accent: ACCENT.green, label: "Sidebar", note: "Always one click away",
    title: "Your favourite bots, pinned right next to your work.",
    lede: "One click away.",
    shot: "cut-pins.png", window: {},
    extras: (box) => `${floater("mira", 150, 130, 800, -6)}${floater("atlas", 124, 330, 830, 6)}${floater("juno", 136, 510, 805, -3)}`,
  }),

  "04-settings": () => feature({
    accent: ACCENT.blue, label: "Bot settings", note: "Atlas, research with sources",
    title: "Give every bot its own face, job, soul and model.",
    lede: "Yours to shape.",
    shot: "cut-botsettings.png", window: { chip: chip("atlas", "Atlas", "") },
    extras: (box) => [["Face, name and blurb", 363, ACCENT.green], ["Skills and memory", 756, ACCENT.purple], ["Its own routines", 1149, ACCENT.amber], ["Any agent and model", 1452, ACCENT.blue]]
      .map(([label, y, accent]) => callout(label, accent, box.left + box.width + 36, box.at(0, y)[1] - 30)).join("") + floater("atlas", 200, box.left + box.width + 380, box.top - 20, 7),
  }),

  "05-brief": () => feature({
    accent: ACCENT.amber, label: "Chat", note: "Mira, Chief of Staff",
    title: "Ask one question. Get the whole day back.",
    lede: "Ask once.",
    shot: "cut-brief.png", window: { maxW: 1300, chip: chip("mira", "Mira", "Chief of Staff") },
    extras: (box) => `${floater("mira", 128, box.left + box.width - 84, box.top - 74, 8)}`,
  }),

  "06-research": () => feature({
    accent: ACCENT.blue, label: "Memory", note: "Atlas, research with sources",
    title: "Answers that cite their sources and stick in memory.",
    lede: "Never ask twice.",
    shot: "cut-research.png", window: { maxW: 1400, chip: chip("atlas", "Atlas", "Research with sources") },
    extras: (box) => `${floater("atlas", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("Saved to memory", ACCENT.blue, box.left + box.width - 360, box.at(0, META["cut-research.png"].height - 92)[1])}`,
  }),

  "07-cards": () => feature({
    accent: ACCENT.purple, label: "Generative UI", note: "Forge, releases and on-call",
    title: "Replies that come alive with metrics, tables and buttons.",
    lede: "Not walls of text.",
    shot: "cut-release.png", window: { maxW: 1300, chip: chip("forge", "Forge", "Releases and on-call") },
    extras: (box) => `${floater("forge", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("Buttons reply for you", ACCENT.purple, box.at(980, 0)[0], box.at(0, META["cut-release.png"].height - 150)[1])}`,
  }),

  "08-skills": () => feature({
    accent: ACCENT.purple, label: "Skills & tools", note: "One library for every bot",
    title: "One library of skills and tools, switched on per bot.",
    lede: "Plug in anything.",
    shot: "cut-library.png", window: { chip: chip("forge", "Skills & Tools", "") },
    extras: (box) => `${floater("forge", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("On for Forge →", ACCENT.green, box.left - 300, box.at(0, 1926)[1] - 32)}`,
  }),

  "13-apps": () => feature({
    accent: ACCENT.blue, label: "Connected apps", note: "Composio catalog",
    title: "Over 2,000 apps your bots can use, one click to connect.",
    lede: "Plug in your stack.",
    shot: "cut-apps.png", window: { chip: chip("juno", "Connected apps", "") },
    extras: (box) => `${floater("juno", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("Powered by Composio", ACCENT.blue, 120, 830)}`,
  }),

  "09-team": () => feature({
    accent: ACCENT.coral, label: "Teams", note: "Studio, five bots",
    title: "A Chief of Staff hands every task to the right bot.",
    lede: "Teams that delegate.",
    shot: "cut-team.png", window: { maxW: 1240, chip: chip("mira", "Studio", "Team map") },
    extras: (box) => `${floater("pixel", 118, box.left + box.width - 84, box.top - 74, 8)}${floater("juno", 96, box.left + box.width - 190, box.top - 56, -6)}`,
  }),

  "10-approve": () => feature({
    accent: ACCENT.teal, label: "Proposals", note: "Nothing changes without you",
    title: "Bots rewire your setup. Nothing moves without you.",
    lede: "You approve.",
    shot: "cut-proposal.png", window: { cropBottom: 0.2, chip: chip("mira", "Mira", "Chief of Staff") },
    extras: (box) => `${floater("mira", 124, box.left + box.width - 84, box.top - 74, 8)}`,
  }),

  "11-routines": () => feature({
    accent: ACCENT.amber, label: "Routines", note: "Forge, two routines",
    title: "Work that runs on a schedule, an interval or a webhook.",
    lede: "While you sleep.",
    shot: "cut-routines.png", window: { maxW: 1180, chip: chip("forge", "Forge", "Routines") },
    extras: (box) => `${floater("forge", 124, box.left + box.width - 84, box.top - 74, 7)}${callout("Starts on a webhook", ACCENT.amber, box.at(900, 0)[0], box.at(0, META["cut-routines.png"].height - 92)[1])}`,
  }),

  "12-chats": () => feature({
    accent: ACCENT.green, label: "Chats", note: "Live status for every bot",
    title: "See which bot is working and who has news for you.",
    lede: "At a glance.",
    shot: "cut-list.png", window: { cropTop: 0.43 },
    extras: (box) => `${callout("New reply", ACCENT.green, box.left - 250, box.at(0, META["cut-list.png"].height - 222)[1] - 30)}${floater("pixel", 150, 130, 820, -6)}${floater("forge", 124, 330, 850, 6)}`,
  }),

  // Simplified Chinese, for translations.zh-CN.media.
  "zh-01-crew": () => crewFrame({
    label: "机器人", note: "Paseo 插件",
    title: "一整支 AI 机器人团队，在 Paseo 里为你工作。",
    lede: "几秒就能上岗。",
    roles: (role) => ({ "Chief of Staff": "幕僚长", Research: "研究", Inbox: "收件箱", Releases: "发布", Community: "社区" })[role],
  }),
  "zh-02-sidebar": () => feature({
    accent: ACCENT.green, label: "侧边栏", note: "一键即达",
    title: "常用的机器人，就固定在你的工作旁边。",
    lede: "一键即达。",
    shot: "cut-pins-zh.png", window: {},
    extras: (box) => `${floater("mira", 150, 130, 800, -6)}${floater("atlas", 124, 330, 830, 6)}${floater("juno", 136, 510, 805, -3)}`,
  }),
  "zh-03-team": () => feature({
    accent: ACCENT.coral, label: "团队", note: "Studio，五个机器人",
    title: "幕僚长把每项任务交给最合适的机器人。",
    lede: "会分工的团队。",
    shot: "cut-team-zh.png", window: { maxW: 1240, chip: chip("mira", "Studio", "团队图") },
    extras: (box) => `${floater("pixel", 118, box.left + box.width - 84, box.top - 74, 8)}${floater("juno", 96, box.left + box.width - 190, box.top - 56, -6)}`,
  }),
  "zh-04-chats": () => feature({
    accent: ACCENT.green, label: "聊天", note: "每个机器人的实时状态",
    title: "哪个机器人在工作、谁有新消息，一眼就知道。",
    lede: "一目了然。",
    shot: "cut-list-zh.png", window: { cropTop: 0.43 },
    extras: (box) => `${floater("pixel", 150, 130, 820, -6)}${floater("forge", 124, 330, 850, 6)}`,
  }),
};

const ICON = () => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}
  html, body { width: 512px; height: 512px; background: transparent; }
  .tile { position: absolute; left: 16px; top: 16px; }</style></head>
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
