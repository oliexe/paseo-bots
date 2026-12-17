import { describe, expect, it, vi } from "vitest";
import { botSetupFingerprint, chatSettingsDrift, SETUP_LABEL, startBotChat, type ChatApi } from "../shared/chat";
import { EMPTY_LIBRARY } from "../shared/bot";
import { makeBot } from "./helpers";

describe("chat settings drift", () => {
  const bot = makeBot({ provider: "claude", soul: "Be brief.", skillIds: ["b", "a"], mcpServerIds: ["fs"], alwaysAllow: ["fs/read"] });

  it("ignores ordering and surrounding whitespace, and changes with the soul, memory, skills, servers and grants", () => {
    const base = botSetupFingerprint(bot);
    expect(base).toMatch(/^[0-9a-f]{8}$/);
    expect(botSetupFingerprint({ ...bot, skillIds: ["a", "b"], soul: " Be brief.\n" })).toBe(base);
    for (const patch of [{ soul: "Be thorough." }, { memory: false }, { skillIds: ["a"] }, { mcpServerIds: [] }, { alwaysAllow: ["fs/write"] }]) {
      expect(botSetupFingerprint({ ...bot, ...patch })).not.toBe(base);
    }
    // Live-editable settings don't count.
    expect(botSetupFingerprint({ ...bot, model: "other", thinkingOptionId: "high", modeId: "plan" } as typeof bot)).toBe(base);
  });

  it("reports a provider change and a setup change, and nothing for matching or unlabeled chats", () => {
    const labels = { "paseo-bots.bot": bot.id, [SETUP_LABEL]: botSetupFingerprint(bot) };
    expect(chatSettingsDrift(bot, null)).toBeNull();
    expect(chatSettingsDrift(bot, { provider: "claude", labels })).toBeNull();
    // Chats from before the label only compare the provider.
    expect(chatSettingsDrift({ ...bot, soul: "New" }, { provider: "claude", labels: { "paseo-bots.bot": bot.id } })).toBeNull();
    expect(chatSettingsDrift({ ...bot, provider: "codex" }, { provider: "claude", labels })).toEqual({ provider: true, setup: false });
    expect(chatSettingsDrift({ ...bot, soul: "New" }, { provider: "claude", labels })).toEqual({ provider: false, setup: true });
    expect(chatSettingsDrift({ ...bot, provider: "codex", mcpServerIds: [] }, { provider: "claude", labels })).toEqual({ provider: true, setup: true });
  });

  it("labels new chats with the setup they start with", async () => {
    const create = vi.fn(async () => ({ id: "chat" }));
    const snapshot = { projectId: "project", projectRootPath: "/bots", workspaceDirectory: "/bots/inbox", title: "Inbox", background: true };
    const handle = { current: () => snapshot, refresh: async () => snapshot, setTitle: vi.fn(), archive: vi.fn(), agents: { create } };
    const api = {
      projects: { list: async () => ({ projects: [snapshot] }) },
      workspaces: { list: vi.fn(async () => ({ entries: [snapshot] })), ref: vi.fn(() => handle), open: vi.fn(async () => handle), create: vi.fn(async () => handle) },
      providers: { snapshot: async () => ({ entries: [] }) },
    } satisfies ChatApi;
    await startBotChat(api, { bot: { ...bot, model: "model" }, library: EMPTY_LIBRARY, placement: { path: "/bots/inbox", projectRoot: "/bots" }, prompt: "Hi", systemPrompt: "Help" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ labels: { "paseo-bots.bot": bot.id, [SETUP_LABEL]: botSetupFingerprint(bot) } }));
  });
});
