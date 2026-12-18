import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { archiveBotChat, isChatArchiving } from "../client/chat-archive";
import { listBotChats, type BotChat } from "../client/chat-directory";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeChat(id: string, updatedAt = "2026-12-18T00:00:00Z"): BotChat {
  return {
    id,
    title: id,
    updatedAt,
    createdAt: updatedAt,
    archivedAt: null,
    activityAt: updatedAt,
  } as unknown as BotChat;
}

describe("archiveBotChat", () => {
  it("transitions and clears sidebar caches immediately before archive() resolves", async () => {
    const queryClient = new QueryClient();
    const cancelSpy = vi.spyOn(queryClient, "cancelQueries");
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const chatsKey = ["paseo-bots", "chats", "local", "bot-1"] as const;
    queryClient.setQueryData(chatsKey, [makeChat("c1"), makeChat("c2"), makeChat("c3")]);

    const pending = deferred<void>();
    const archive = vi.fn(() => pending.promise);
    const events: string[] = [];

    archiveBotChat({
      api: { agents: { ref: () => ({ archive }) } } as never,
      hostKey: "local",
      botId: "bot-1",
      chatId: "c2",
      queryClient,
      unpin: () => {
        events.push("unpin");
        return () => events.push("restore-pin");
      },
      forgetDraft: () => events.push("forget-draft"),
      onTransition: () => events.push("transition"),
      onBackgroundError: () => events.push("error"),
    });

    // All local UI & cache transitions happen synchronously before the network call settles.
    expect(events).toEqual(["unpin", "forget-draft", "transition"]);
    expect(isChatArchiving("local", "c2")).toBe(true);
    expect(cancelSpy).toHaveBeenCalledWith({ queryKey: chatsKey });
    expect(queryClient.getQueryData<BotChat[]>(chatsKey)?.map((c) => c.id)).toEqual(["c1", "c3"]);
    expect(archive).toHaveBeenCalledTimes(1);

    // Concurrent chat directory refetches ignore the archiving chat while in flight.
    const listed = await listBotChats(
      {
        agents: {
          list: vi.fn(async () => ({
            entries: [
              { agent: { id: "c1", updatedAt: "2026-12-18T00:00:00Z", archivedAt: null } },
              { agent: { id: "c2", updatedAt: "2026-12-18T00:00:00Z", archivedAt: null } },
            ],
            pageInfo: { hasMore: false },
          })),
        },
      } as never,
      "bot-1",
      undefined,
      "local",
    );
    expect(listed.map((c) => c.id)).toEqual(["c1"]);

    // Duplicate archive triggers while in flight do not send a second RPC.
    const secondTransition = vi.fn();
    archiveBotChat({
      api: { agents: { ref: () => ({ archive }) } } as never,
      hostKey: "local",
      botId: "bot-1",
      chatId: "c2",
      queryClient,
      onTransition: secondTransition,
      onBackgroundError: vi.fn(),
    });
    expect(archive).toHaveBeenCalledTimes(1);
    expect(secondTransition).toHaveBeenCalledTimes(1);

    pending.resolve();
    await pending.promise;
    await Promise.resolve();

    expect(isChatArchiving("local", "c2")).toBe(false);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: chatsKey });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["paseo-bots", "subagents", "local", "c2"] });
    expect(events).not.toContain("restore-pin");
    expect(events).not.toContain("error");
  });

  it("rolls back the chat at its original index, restores pins, and reports on background failure", async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const chatsKey = ["paseo-bots", "chats", "remote-1", "bot-2"] as const;
    queryClient.setQueryData(chatsKey, [makeChat("a"), makeChat("b"), makeChat("c")]);

    const pending = deferred<void>();
    const restorePin = vi.fn();
    const onTransition = vi.fn();
    const onBackgroundError = vi.fn();

    archiveBotChat({
      api: { agents: { ref: () => ({ archive: () => pending.promise }) } } as never,
      hostKey: "remote-1",
      botId: "bot-2",
      chatId: "b",
      queryClient,
      unpin: () => restorePin,
      onTransition,
      onBackgroundError,
    });

    expect(onTransition).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData<BotChat[]>(chatsKey)?.map((c) => c.id)).toEqual(["a", "c"]);

    pending.reject(new Error("daemon timeout"));
    await Promise.resolve();
    await Promise.resolve();

    expect(isChatArchiving("remote-1", "b")).toBe(false);
    expect(queryClient.getQueryData<BotChat[]>(chatsKey)?.map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(restorePin).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: chatsKey });
    expect(onBackgroundError).toHaveBeenCalledWith(expect.objectContaining({ message: "daemon timeout" }));
  });
});
