import { describe, expect, it, vi } from "vitest";
import { ChatControls } from "../server/chat-controls";
import { isSilentReply, replyExcerpt, replyNotification } from "../shared/notify";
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
  const daemon = { rename: vi.fn(async () => {}), clearAttention: vi.fn(async () => {}), deleteAgent: vi.fn(async () => {}) };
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
});
