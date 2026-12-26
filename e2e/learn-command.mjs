// Regression for a provider /learn colliding with Bots' native composer command.
// Runs in an isolated daemon with a scripted provider; no model or account.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startScriptedEnv } from "paseo-scripted-provider-testkit";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, "node_modules", ".bin");
const env = await startScriptedEnv({
  pluginSource: path.join(here, "node_modules", "paseo-scripted-provider"),
  extraPlugins: [{ source: process.env.BOT_PLUGIN_SOURCE || path.resolve(here, ".."), id: "paseo-bots" }],
  script: {
    commands: [{ name: "learn", description: "Provider learning command", argumentHint: "[focus]" }],
    scenarios: { default: [{ text: "Ready" }] },
  },
  extraEnv: { PATH: bin + path.delimiter + process.env.PATH, PASEO_WEB_UI_ENABLED: "true" },
});
let browser;
try {
  const regular = await env.createAgent({ title: "Regular learning", prompt: "regular setup" });
  await env.waitForFinish(regular.id);
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, locale: "en-US" });
  const visible = (locator) => locator.filter({ visible: true }).first();
  const text = (value, exact = true) => visible(page.getByText(value, { exact }));
  const button = (value) => visible(page.getByRole("button", { name: value, exact: true }));
  const press = async (locator) => {
    await locator.waitFor({ state: "visible", timeout: 30_000 });
    const box = await locator.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(700);
  };
  const send = async (input, message) => {
    await input.waitFor({ state: "visible" });
    await input.fill(message);
    await input.press("Enter");
  };
  const nativeComposer = () => visible(page.locator("[data-composer-input]"));
  const botComposer = () => visible(page.locator('textarea[aria-label^="Message "]'));
  const promptRecords = () => env.readRecord().filter((record) => record.kind === "prompt");
  const waitForPrompt = (predicate) => env.waitForRecord((record) => record.kind === "prompt" && predicate(record), { timeoutMs: 10_000 });

  await page.goto(`http://${env.daemon.host}/`);
  await page.waitForTimeout(3000);
  if (await text("Skip setup").count()) await press(text("Skip setup"));
  for (let i = 0; i < 3 && await button("Allow").count(); i++) await press(button("Allow"));

  // Open a regular Agent chat and issue the provider's command. The unpatched
  // plugin intercepts this before the provider receives anything.
  await press(text("regular setup"));
  await send(nativeComposer(), "/learn native focus");
  await waitForPrompt((record) => record.command?.name === "learn" && record.command?.arguments === "native focus");
  assert.equal(await text("/learn works in bot chats.").count(), 0);
  await env.waitForFinish(regular.id);
  console.log("PASS: /learn reaches a normal chat's provider");

  // The namespaced command still must not send a Bots prompt to a regular Agent.
  const previous = promptRecords().length;
  await send(nativeComposer(), "/bot-learn forbidden focus");
  await text("/bot-learn works in bot chats.").waitFor({ state: "visible" });
  assert.equal(promptRecords().length, previous);
  console.log("PASS: /bot-learn rejects non-Bot chats without sending");

  // Create a Bot through its actual UI. Its dedicated composer keeps /learn.
  await press(text("Bots"));
  await press(text("New bot"));
  await press(text("General assistant"));
  await send(botComposer(), "bot setup");
  const setup = await waitForPrompt((record) => record.text === "bot setup");
  await text("Ready").waitFor({ state: "visible" });
  await send(botComposer(), "/learn dedicated focus");
  await waitForPrompt((record) => record.sessionId === setup.sessionId && record.text.includes("Focus on: dedicated focus.") && record.text.includes("propose_skill"));
  console.log("PASS: dedicated Bots composer retains /learn");

  // Open that same bot in Paseo's own composer and invoke the renamed action.
  await press(button("Bot list options"));
  await press(text("Use Paseo chat on this device"));
  await visible(page.getByTestId("bots-paseo-chat")).waitFor({ state: "visible" });
  await send(nativeComposer(), "/bot-learn native bot focus");
  await waitForPrompt((record) => record.sessionId === setup.sessionId && record.text.includes("Focus on: native bot focus.") && record.text.includes("propose_skill"));
  console.log("PASS: /bot-learn works in Paseo's native view of a Bot chat");
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await browser?.close();
  await env.stop();
}
