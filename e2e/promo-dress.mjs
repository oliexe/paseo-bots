// Dresses the crew promo-stage.mjs left running for the listing images: real-looking agents
// instead of the scripted provider, and a library of skills and MCP servers switched on per bot.
// Edits the daemon's settings document directly, then reloads the plugin.
// Usage: node promo-dress.mjs [--undress]   (--undress: back to the scripted provider, so new chats work)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { host, home } = JSON.parse(fs.readFileSync(path.join(here, "out-promo", "env.json"), "utf8"));
const file = path.join(home, "plugin-settings", "paseo-bots", "bots.json");
const document = JSON.parse(fs.readFileSync(file, "utf8"));
const values = document.values;
const now = new Date().toISOString();

const skill = (id, description, source) => ({ id, description, source, enabled: true, createdAt: now, updatedAt: now });
const tool = (name, description) => ({ name, description });
const server = (id, name, description, config, tools) => ({ id, name, description, enabled: true, config, tools, checkedAt: now, checkError: null, createdAt: now, updatedAt: now });

values.library = {
  skills: [
    skill("daily-brief", "Turns calendars, threads and open tasks into a five-line morning brief.", ""),
    skill("competitor-scan", "Checks competitors' pricing pages and changelogs and reports what moved.", "github.com/paseo-bots/skills/competitor-scan"),
    skill("inbox-triage", "Sorts new mail into reply, delegate, read later and archive.", "github.com/paseo-bots/skills/inbox-triage"),
    skill("release-notes", "Writes release notes from merged pull requests, grouped by area.", ""),
    skill("community-digest", "Groups the week's community questions and drafts answers.", "github.com/paseo-bots/skills/community-digest"),
  ],
  mcpServers: [
    server("mcp-github", "github", "Issues, pull requests and releases.", { type: "http", url: "https://api.githubcopilot.com/mcp/", headers: {} },
      [tool("list_pull_requests", ""), tool("create_issue", ""), tool("get_release", ""), tool("search_code", "")]),
    server("mcp-linear", "linear", "Projects, cycles and issues.", { type: "http", url: "https://mcp.linear.app/mcp", headers: {}, oauth: true },
      [tool("list_issues", ""), tool("save_issue", ""), tool("list_cycles", "")]),
    server("mcp-search", "web-search", "Search the web and read pages.", { type: "stdio", command: "npx", args: ["-y", "web-search-mcp"], env: {} },
      [tool("search", ""), tool("fetch_page", "")]),
    server("mcp-sentry", "sentry", "Errors and releases from Sentry.", { type: "http", url: "https://mcp.sentry.dev/mcp", headers: {}, oauth: true },
      [tool("list_issues", ""), tool("get_event", "")]),
  ],
};

const DRESS = {
  Mira: { provider: "claude", model: "claude-opus-5-5", skillIds: ["daily-brief"], mcpServerIds: ["mcp-linear"] },
  Atlas: { provider: "claude", model: "claude-opus-5-5", skillIds: ["competitor-scan"], mcpServerIds: ["mcp-search"] },
  Juno: { provider: "claude", model: "claude-sonnet-5-5", skillIds: ["inbox-triage"], mcpServerIds: [] },
  Forge: { provider: "codex", model: "gpt-5.5-codex", skillIds: ["release-notes"], mcpServerIds: ["mcp-github", "mcp-sentry"] },
  Pixel: { provider: "claude", model: "claude-sonnet-5-5", skillIds: ["community-digest"], mcpServerIds: ["mcp-search"] },
};
// Each bot's blob: a seed that picks a distinct shape, and a vivid colour.
const FACES = {
  Mira: { seed: "mira-13", palette: 5 },
  Atlas: { seed: "atlas-11", palette: 9 },
  Juno: { seed: "juno-23", palette: 0 },
  Forge: { seed: "forge-5", palette: 1 },
  Pixel: { seed: "pixel-38", palette: 11 },
};
const undress = process.argv.includes("--undress");
for (const bot of values.bots) {
  Object.assign(bot, undress ? { provider: "scripted", model: null } : DRESS[bot.name] ?? {});
  if (FACES[bot.name]) bot.avatar = { ...bot.avatar, ...FACES[bot.name], style: "blob", imageUrl: null };
}

fs.writeFileSync(file, JSON.stringify(document, null, 2));
execFileSync("paseo", ["--host", host, "plugin", "reload", "paseo-bots"], { stdio: "inherit" });
console.log("Dressed.");
