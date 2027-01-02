import { describe, expect, it, vi } from "vitest";
import { ChatControls } from "../server/chat-controls";
import { DaemonControl } from "../server/daemon-control";
import { isSilentReply, replyExcerpt, replyNotification } from "../shared/notify";
import { chatCapabilitiesRpc, chatSwitchProviderRpc } from "../shared/rpc";
import { fakeHost, makeBot } from "./helpers";

const base = {
  bot: { id: "bot-1", name: "Inbox", notify: "chats" as const },
  chatId: "chat-1",
  chatTitle: "Triage the mail",
  routine: false,
  background: true,
  outcome: "completed" as const,
  reply: "Three new emails. **Two** need a reply.",
  turnId: "turn-1",
};

describe("reply notifications", () => {
  it("notifies a finished reply with the bot, the chat and a plain excerpt", () => {
    expect(replyNotification(base)).toEqual({
      title: "Inbox · Triage the mail",
      body: "Three new emails. Two need a reply.",
      key: "reply:chat-1:turn-1",
      open: { type: "screen", screenId: "bot-chat", params: { botId: "bot-1", chatId: "chat-1", title: "Inbox" } },
    });
  });

  it("stays quiet for silence markers and empty replies", () => {
    for (const reply of ["NO_REPLY", "  [SILENT] ", "HEARTBEAT_OK.", "", "   "]) {
      expect(isSilentReply(reply)).toBe(true);
      expect(replyNotification({ ...base, reply })).toBeNull();
    }
    expect(isSilentReply("NO_REPLY needed, but here's a summary")).toBe(false);
  });

  it("follows the bot's setting: chats only, everything, or off", () => {
    expect(replyNotification({ ...base, routine: true })).toBeNull();
    expect(replyNotification({ ...base, routine: true, bot: { ...base.bot, notify: "all" } })).not.toBeNull();
    expect(replyNotification({ ...base, bot: { ...base.bot, notify: "off" } })).toBeNull();
  });

  it("leaves visible-workspace chats to Paseo and skips stopped turns", () => {
    expect(replyNotification({ ...base, background: false })).toBeNull();
    expect(replyNotification({ ...base, outcome: "canceled" })).toBeNull();
  });

  it("says when a turn failed, even with no reply", () => {
    expect(replyNotification({ ...base, outcome: "failed", reply: "", error: "Quota exceeded" })?.body).toBe("Couldn't finish: Quota exceeded");
  });

  it("drops the legacy [Bot] title prefix and markdown from the excerpt", () => {
    expect(replyNotification({ ...base, chatTitle: "[Inbox] Weekly" })?.title).toBe("Inbox · Weekly");
    expect(replyExcerpt("# Plan\n- [link](https://x.y) one\n```ts\ncode\n```\n> done")).toBe("Plan link one done");
    expect(replyExcerpt("a".repeat(400)).length).toBe(280);
  });
});

function controls(now = { t: 1_000 }) {
  const bot = makeBot({ id: "bot-1", name: "Inbox" });
  const host = fakeHost([bot]);
  vi.spyOn(host, "botIdOf").mockImplementation(async (id) => (id.startsWith("chat") ? "bot-1" : null));
  const daemon = { rename: vi.fn(async () => {}), clearAttention: vi.fn(async () => {}), deleteAgent: vi.fn(async () => {}), configureAgent: vi.fn(async () => {}) };
  const notifier = { send: vi.fn(async () => ({ status: "sent" as const, notificationId: "n" })) };
  return { host, daemon, notifier, now, chats: new ChatControls(host, daemon, notifier, () => now.t) };
}

const turn = (agentId = "chat-1") => ({
  agent: { id: agentId, workspaceId: null, parentAgentId: null, provider: "claude", cwd: "/", title: null, background: false, metadata: {} },
  outcome: { kind: "completed" as const },
  turnId: "t1",
});
const ended = { botId: "bot-1", title: "Mail", routineId: null, reply: "Done." };

describe("chat controls", () => {
  it("clears attention only for bot chats the user is looking at", async () => {
    const { chats, daemon } = controls();
    expect(await chats.seen(["chat-1", "other-agent"], true)).toEqual({ cleared: 1 });
    expect(daemon.clearAttention).toHaveBeenCalledWith(["chat-1"]);
  });

  it("doesn't notify about a chat on screen, and clears its new dot instead", async () => {
    const { chats, daemon, notifier } = controls();
    await chats.seen(["chat-1"], true);
    daemon.clearAttention.mockClear();
    await chats.turnEnded(turn(), ended);
    expect(notifier.send).not.toHaveBeenCalled();
    expect(daemon.clearAttention).toHaveBeenCalledWith(["chat-1"]);
  });

  it("keeps bot reply notifications for background agents", async () => {
    const { chats, notifier } = controls();
    await chats.turnEnded({ ...turn(), agent: { ...turn().agent, background: true, workspaceId: "wks-bg" } }, ended);
    expect(notifier.send).toHaveBeenCalledTimes(1);
  });

  it("notifies failed replies for background bot agents", async () => {
    const { chats, notifier } = controls();
    await chats.turnEnded(
      {
        ...turn(),
        agent: { ...turn().agent, background: true, workspaceId: "wks-bg" },
        outcome: { kind: "failed", error: { message: "Quota exceeded" } },
      },
      { ...ended, reply: "" },
    );
    expect(notifier.send).toHaveBeenCalledWith(expect.objectContaining({ body: "Couldn't finish: Quota exceeded" }));
  });

  it("notifies once the chat is closed or the heartbeat lapses", async () => {
    const { chats, notifier, now } = controls();
    await chats.seen(["chat-1"], true);
    await chats.seen(["chat-1"], false);
    await chats.turnEnded(turn(), ended);
    expect(notifier.send).toHaveBeenCalledTimes(1);
    await chats.seen(["chat-1"], true);
    now.t += 60_000;
    await chats.turnEnded(turn(), ended);
    expect(notifier.send).toHaveBeenCalledTimes(2);
  });

  it("does nothing for agents that aren't bot chats, or without notifications", async () => {
    const { chats, notifier, host, daemon } = controls();
    await chats.turnEnded(turn("other"), null);
    expect(notifier.send).not.toHaveBeenCalled();
    const quiet = new ChatControls(host, daemon, null);
    await expect(quiet.turnEnded(turn(), ended)).resolves.toBeUndefined();
  });

  it("renames bot chats and refuses other agents", async () => {
    const { chats, daemon } = controls();
    const handlers = new Map<string, (input: never) => unknown>();
    chats.register({ handle: ((contract: { name: string }, handler: (input: never) => unknown) => handlers.set(contract.name, handler)) as never });
    await expect(handlers.get("bots.chat.rename")!({ agentId: "chat-1", title: "Q1 research" } as never)).resolves.toEqual({ ok: true });
    expect(daemon.rename).toHaveBeenCalledWith("chat-1", "Q1 research");
    await expect(handlers.get("bots.chat.rename")!({ agentId: "other", title: "x" } as never)).rejects.toThrow(/bot chats/);
  });

  it("configures bot chats and refuses other agents", async () => {
    const { chats, daemon } = controls();
    const handlers = new Map<string, (input: never) => unknown>();
    chats.register({ handle: ((contract: { name: string }, handler: (input: never) => unknown) => handlers.set(contract.name, handler)) as never });
    await expect(
      handlers.get("bots.chat.configure")!({ agentId: "chat-1", modelId: "gemini-4-neon", thinkingOptionId: "high" } as never),
    ).resolves.toEqual({ ok: true });
    expect(daemon.configureAgent).toHaveBeenCalledWith("chat-1", { modelId: "gemini-4-neon", thinkingOptionId: "high" });
    await expect(
      handlers.get("bots.chat.configure")!({ agentId: "other", modeId: "auto" } as never),
    ).rejects.toThrow(/bot chats/);
  });
});

describe("DaemonControl.configureAgent", () => {
  it("gates applyAgentConfig on agentConfigApply capability and uses single-field setters otherwise", async () => {
    let serverInfo: { features?: { agentConfigApply?: boolean } } | null = { features: { agentConfigApply: true } };
    const fakeDaemon = {
      getLastServerInfoMessage: vi.fn(() => serverInfo),
      setAgentModel: vi.fn(async () => {}),
      setAgentThinkingOption: vi.fn(async () => {}),
      setAgentMode: vi.fn(async () => {}),
      applyAgentConfig: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    const control = new DaemonControl(async () => fakeDaemon as never);

    await control.configureAgent("chat-1", { modeId: "plan" });
    expect(fakeDaemon.setAgentMode).toHaveBeenCalledWith("chat-1", "plan");
    expect(fakeDaemon.applyAgentConfig).not.toHaveBeenCalled();

    await control.configureAgent("chat-1", { modelId: "opus", thinkingOptionId: "medium" });
    expect(fakeDaemon.applyAgentConfig).toHaveBeenCalledWith("chat-1", { modelId: "opus", thinkingOptionId: "medium" });
    expect(fakeDaemon.setAgentModel).not.toHaveBeenCalled();

    serverInfo = { features: { agentConfigApply: false } };
    await control.configureAgent("chat-1", { modelId: "neon", thinkingOptionId: "low" });
    expect(fakeDaemon.applyAgentConfig).toHaveBeenCalledTimes(1);
    expect(fakeDaemon.setAgentModel).toHaveBeenCalledWith("chat-1", "neon");
    expect(fakeDaemon.setAgentThinkingOption).toHaveBeenCalledWith("chat-1", "low");

    serverInfo = null;
    await control.configureAgent("chat-1", { modelId: "flash", modeId: "auto" });
    expect(fakeDaemon.applyAgentConfig).toHaveBeenCalledTimes(1);
    expect(fakeDaemon.setAgentModel).toHaveBeenCalledWith("chat-1", "flash");
    expect(fakeDaemon.setAgentMode).toHaveBeenCalledWith("chat-1", "auto");

    await control.stop();
  });
});

describe("BotsHost workspace fallback", () => {
  function setupHost(
    bots: ReturnType<typeof makeBot>[],
    agentsById: Record<string, { id: string; title: string | null; workspaceId?: string; labels?: Record<string, string>; internal?: boolean }>,
    workspacesById: Record<string, { id: string; background?: boolean; projectRootPath: string; workspaceDirectory?: string; title?: string | null }>,
  ) {
    const host = fakeHost(bots);
    host.attach({
      agents: {
        ref: (id: string) => ({
          refresh: async () => (agentsById[id] ? { agent: agentsById[id] } : null),
        }),
      },
      workspaces: {
        ref: (id: string) => ({
          refresh: async () => workspacesById[id] ?? null,
        }),
      },
    } as never);
    return host;
  }

  it("resolves an unlabeled chat in a managed or custom-cwd bot workspace", async () => {
    const managedBot = makeBot({ id: "bot-1", name: "Inbox" });
    const cwdBot = makeBot({ id: "bot-2", name: "RepoBot", cwd: "/projects/app", chatWorkspace: "visible" });
    const host = setupHost(
      [managedBot, cwdBot],
      {
        "chat-managed": { id: "chat-managed", title: "Opened in Paseo", workspaceId: "wks-1", labels: {} },
        "chat-cwd": { id: "chat-cwd", title: "Repo thread", workspaceId: "wks-2", labels: {} },
      },
      {
        "wks-1": { id: "wks-1", background: true, projectRootPath: "/data/Bots", workspaceDirectory: "/data/Bots/bot-1", title: "Inbox" },
        "wks-2": { id: "wks-2", background: false, projectRootPath: "/projects/app", workspaceDirectory: "/projects/app", title: "RepoBot" },
      },
    );

    await expect(host.chatOf("chat-managed")).resolves.toEqual({ botId: "bot-1", title: "Opened in Paseo", routineId: null, labels: {} });
    await expect(host.botIdOf("chat-managed")).resolves.toBe("bot-1");
    await expect(host.chatOf("chat-cwd")).resolves.toEqual({ botId: "bot-2", title: "Repo thread", routineId: null, labels: {} });
  });

  it("ignores subagents, internal agents, and agents in unrelated workspaces", async () => {
    const bot = makeBot({ id: "bot-1", name: "Inbox", cwd: "/projects/app", chatWorkspace: "background" });
    const host = setupHost(
      [bot],
      {
        subagent: { id: "subagent", title: "Helper", workspaceId: "wks-bot", labels: { "paseo.parent-agent-id": "parent-1" } },
        "internal-agent": { id: "internal-agent", title: "Internal", workspaceId: "wks-bot", labels: {}, internal: true },
        "auto-rename": { id: "auto-rename", title: "Auto-rename", workspaceId: "wks-bot", labels: { "paseo-bots.helper": "auto-rename" } },
        "wrong-title": { id: "wrong-title", title: "Unrelated", workspaceId: "wks-other-title", labels: {} },
        "wrong-mode": { id: "wrong-mode", title: "Visible", workspaceId: "wks-visible", labels: {} },
      },
      {
        "wks-bot": { id: "wks-bot", background: true, projectRootPath: "/projects/app", workspaceDirectory: "/projects/app", title: "Inbox" },
        "wks-other-title": { id: "wks-other-title", background: true, projectRootPath: "/projects/app", workspaceDirectory: "/projects/app", title: "Other" },
        "wks-visible": { id: "wks-visible", background: false, projectRootPath: "/projects/app", workspaceDirectory: "/projects/app", title: "Inbox" },
      },
    );

    await expect(host.chatOf("subagent")).resolves.toBeNull();
    await expect(host.chatOf("internal-agent")).resolves.toBeNull();
    await expect(host.chatOf("auto-rename")).resolves.toBeNull();
    await expect(host.chatOf("wrong-title")).resolves.toBeNull();
    await expect(host.chatOf("wrong-mode")).resolves.toBeNull();
  });

  it("exposes capabilities and switches providers only for bot chats", async () => {
    const bot = makeBot({ id: "bot-1", name: "Inbox" });
    const host = fakeHost([bot]);
    vi.spyOn(host, "botIdOf").mockImplementation(async (id) => (id.startsWith("chat") ? "bot-1" : null));
    const daemon = {
      rename: vi.fn(async () => {}),
      clearAttention: vi.fn(async () => {}),
      deleteAgent: vi.fn(async () => {}),
      configureAgent: vi.fn(async () => {}),
      supportsProviderSwitching: vi.fn(async () => true),
      switchAgentProvider: vi.fn(async () => ({ queued: true })),
    };
    const chats = new ChatControls(host, daemon, null);
    const handlers = new Map<string, (input: never, context: never) => Promise<unknown>>();
    chats.register({
      handle: ((rpc: { name: string }, handler: (input: never, context: never) => Promise<unknown>) => {
        handlers.set(rpc.name, handler);
      }) as never,
    });

    await expect(handlers.get(chatCapabilitiesRpc.name)!({} as never, {} as never)).resolves.toEqual({
      providerSwitching: true,
    });
    await expect(
      handlers.get(chatSwitchProviderRpc.name)!(
        {
          agentId: "chat-1",
          provider: "opencode",
          model: "deepseek-v4",
          text: "continue here",
        } as never,
        {} as never,
      ),
    ).resolves.toEqual({ ok: true, queued: true });
    expect(daemon.switchAgentProvider).toHaveBeenCalledWith("chat-1", {
      provider: "opencode",
      model: "deepseek-v4",
      text: "continue here",
    });

    await expect(
      handlers.get(chatSwitchProviderRpc.name)!(
        { agentId: "other-agent", provider: "opencode", text: "hi" } as never,
        {} as never,
      ),
    ).rejects.toThrow(/Only bot chats/);
  });
});
