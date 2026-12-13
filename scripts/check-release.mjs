#!/usr/bin/env node
// Checks the things a Paseo plugin release must get right before it reaches npm and the
// registry (paseo.sh/docs/plugins/publishing, getpaseo/plugins README and REVIEW.md):
// versions in step, listing assets present and packed, and overviews the registry accepts.
// Usage: node scripts/check-release.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const json = (file) => JSON.parse(read(file));
const problems = [];
const fail = (message) => problems.push(message);

const pkg = json("package.json");
const manifest = json("paseo-plugin.json");
const shrinkwrap = json("npm-shrinkwrap.json");

// Versions: package.json leads; the lockfile and the splash follow it.
if (shrinkwrap.version !== pkg.version) fail(`npm-shrinkwrap.json version ${shrinkwrap.version} != package.json ${pkg.version}`);
if (shrinkwrap.packages?.[""]?.version !== pkg.version) fail(`npm-shrinkwrap.json root package version != package.json ${pkg.version}`);
const splash = /PLUGIN_VERSION = "([^"]+)"/.exec(read("shared/version.ts"))?.[1];
if (splash !== pkg.version) fail(`shared/version.ts PLUGIN_VERSION ${splash} != package.json ${pkg.version}`);

// Publishing requirements.
if (!pkg.repository?.url) fail("package.json needs repository.url for npm provenance and the registry");
if (pkg.description !== manifest.description) fail("package.json description must match paseo-plugin.json (the registry shows the npm one)");
if (!manifest.requirements?.paseo) fail("paseo-plugin.json needs requirements.paseo");

// Listing assets: package-relative PNGs that exist and ship in the package.
const packed = new Set(JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8" }))[0].files.map((file) => file.path));
const asset = (where, file) => {
  if (/^https:\/\//.test(file)) return;
  if (!/\.(png|jpe?g|webp|gif|mp4|webm)$/i.test(file)) fail(`${where}: ${file} is not a png, jpg, webp, gif, mp4 or webm`);
  if (!fs.existsSync(path.join(root, file))) fail(`${where}: ${file} does not exist`);
  else if (!packed.has(file)) fail(`${where}: ${file} is not in the npm package (check "files")`);
};
if (manifest.icon) {
  if (!/\.png$/i.test(manifest.icon)) fail(`icon ${manifest.icon} must be a PNG`);
  asset("icon", manifest.icon);
}
for (const file of manifest.media ?? []) asset("media", file);
for (const [locale, translation] of Object.entries(manifest.translations ?? {})) {
  for (const file of translation.media ?? []) asset(`translations.${locale}.media`, file);
}

// Overviews: the registry rejects install commands; its style rules forbid em dashes.
for (const file of fs.readdirSync(root).filter((name) => /^OVERVIEW(\.[A-Za-z-]+)?\.md$/.test(name))) {
  const text = read(file);
  if (!packed.has(file)) fail(`${file} is not in the npm package`);
  for (const banned of ["paseo plugin add", "npm install", "npm i "]) {
    if (text.includes(banned)) fail(`${file} mentions "${banned}"; the listing page already shows installation`);
  }
  if (text.includes("—")) fail(`${file} contains an em dash`);
}
if (!packed.has("OVERVIEW.md")) fail("OVERVIEW.md must ship beside paseo-plugin.json");
if (!packed.has("paseo-plugin.json")) fail("paseo-plugin.json must ship in the package");
if (!packed.has("npm-shrinkwrap.json")) fail("npm-shrinkwrap.json must ship so installs are reproducible");

if (problems.length) {
  console.error(`Release check failed:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
  process.exit(1);
}
console.log(`Release check passed for ${pkg.name}@${pkg.version} (${packed.size} files).`);
