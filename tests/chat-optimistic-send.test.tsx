import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cachedChat, filterPendingMessages, useChat, type ChatEntry, type ChatState } from "../client/useChat";
import type { PaseoApi } from "../client/paseo";

const restoreCards = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => restoreCards }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function userEntry(seq: number, text: string, options: { clientMessageId?: string; messageId?: string; timestamp?: string } = {}): ChatEntry {
  return {
    provider: "claude",
    seqStart: seq,
    seqEnd: seq,
    timestamp: options.timestamp ?? "2026-12-21T02:00:00.000Z",
    item: {
      type: "user_message",
      text,
      ...(options.clientMessageId ? { clientMessageId: options.clientMessageId } : {}),
      ...(options.messageId ? { messageId: options.messageId } : {}),
    },
  } as ChatEntry;
}

function page(entries: ChatEntry[]) {
  return {
    entries,
    epoch: "e",
    startCursor: entries[0] ? { epoch: "e", seq: entries[0].seqStart } : null,
    endCursor: entries.at(-1) ? { epoch: "e", seq: entries.at(-1)!.seqStart } : null,
    hasOlder: false,
    hasNewer: false,
    reset: false,
    staleCursor: false,
    gap: false,
    error: null,
    agent: null,
  };
}

let root: ReactTestRenderer | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  vi.useRealTimers();
  restoreCards.mockReset();
});

function makeHost(initial: ChatEntry[]) {
  let entries = initial;
  const refetch = vi.fn(async (options: { direction: string; cursor?: { seq: number } }) => {
    if (options.direction === "after") {
      return page(entries.filter((item) => item.seqEnd > options.cursor!.seq));
    }
    return page(entries.slice(-40));
  });
  const api = {
    agents: {
      ref: () => ({
        current: () => null,
        subscribe: () => () => {},
        refresh: async () => null,
        timeline: { subscribe: () => () => {}, refetch },
      }),
    },
  } as unknown as PaseoApi;
  return {
    api,
    refetch,
    setEntries(next: ChatEntry[]) {
      entries = next;
    },
  };
}

async function mountChat(api: PaseoApi, agentId = "chat-1") {
  let state!: ChatState;
  function Harness({ id, host = api }: { id: string; host?: PaseoApi }) {
    state = useChat(host, id, true, true);
    return null;
  }
  await act(async () => {
    root = create(<Harness id={agentId} />);
  });
  return {
    state: () => state,
    switchTo: async (id: string, host = api) => {
      await act(async () => {
        root!.update(<Harness id={id} host={host} />);
      });
    },
  };
}

describe("filterPendingMessages", () => {
  it("removes exact clientMessageId or messageId matches", () => {
    const pending = [
      { messageId: "m-1", text: "first", timestamp: "2026-12-21T02:00:00.000Z" },
      { messageId: "m-2", text: "second", timestamp: "2026-12-21T02:00:01.000Z" },
    ];
    const entries = [userEntry(1, "first", { clientMessageId: "m-1" })];
    expect(filterPendingMessages(pending, entries)).toEqual([pending[1]]);
  });

  it("matches duplicate text 1:1 and ignores older identical messages", () => {
    const pending = [
      { messageId: "m-new-1", text: "ok", timestamp: "2026-12-21T02:00:20.000Z" },
      { messageId: "m-new-2", text: "ok", timestamp: "2026-12-21T02:00:21.000Z" },
    ];
    const entries = [
      userEntry(1, "ok", { timestamp: "2026-12-21T02:00:00.000Z" }), // 20s earlier -> must not match
      userEntry(2, "ok", { timestamp: "2026-12-21T02:00:20.500Z" }), // matches only one pending message
    ];
    expect(filterPendingMessages(pending, entries)).toEqual([pending[1]]);
  });
});

describe("useChat optimistic user messages", () => {
  it("shows pending messages immediately without mutating the cached timeline, deduplicates on syncNow, and rolls back on failure", async () => {
    vi.useFakeTimers();
    const initial = [userEntry(1, "hello", { clientMessageId: "m-0" })];
    const h = makeHost(initial);
    const chat = await mountChat(h.api, "chat-1");

    expect(chat.state().entries).toHaveLength(1);
    const stableBefore = chat.state().entries;

    await act(async () => {
      chat.state().addPendingMessage!("chat-1", {
        messageId: "m-1",
        text: "optimistic reply",
        timestamp: "2026-12-21T02:00:05.000Z",
      });
    });

    // Shown immediately in entries, while cached server timeline stays clean.
    expect(chat.state().entries).toHaveLength(2);
    expect(chat.state().entries[1]!.item).toMatchObject({
      type: "user_message",
      text: "optimistic reply",
      clientMessageId: "m-1",
    });
    expect(cachedChat(h.api, "chat-1")?.entries).toHaveLength(1);

    // Server confirms the message -> syncNow triggers an immediate "after" refetch.
    const confirmed = userEntry(2, "optimistic reply", {
      clientMessageId: "m-1",
      timestamp: "2026-12-21T02:00:05.200Z",
    });
    h.setEntries([...initial, confirmed]);
    const callsBefore = h.refetch.mock.calls.length;

    await act(async () => {
      chat.state().syncNow!();
    });

    expect(h.refetch.mock.calls.length).toBe(callsBefore + 1);
    expect(h.refetch.mock.calls.at(-1)![0].direction).toBe("after");
    expect(chat.state().entries).toHaveLength(2);
    expect(chat.state().entries[1]!.seqStart).toBe(2);
    expect(cachedChat(h.api, "chat-1")?.entries).toHaveLength(2);

    // Failure path: pending message added then rolled back immediately.
    await act(async () => {
      chat.state().addPendingMessage!("chat-1", {
        messageId: "m-fail",
        text: "will fail",
        timestamp: "2026-12-21T02:00:10.000Z",
      });
    });
    expect(chat.state().entries).toHaveLength(3);

    await act(async () => {
      chat.state().removePendingMessage!("chat-1", "m-fail");
    });
    expect(chat.state().entries).toHaveLength(2);
    expect(stableBefore).toHaveLength(1);
  });

  it("rolls back before the first render and consumes each ID-less echo once per host", async () => {
    vi.useFakeTimers();
    const h = makeHost([userEntry(1, "ok")]);
    const chat = await mountChat(h.api);
    const send = (messageId: string) => chat.state().addPendingMessage!("chat-1", {
      messageId, text: "ok", timestamp: "2026-12-21T02:00:01.000Z",
    });
    await act(async () => {
      send("failed");
      chat.state().removePendingMessage!("chat-1", "failed");
      send("first");
      send("second");
    });
    expect(chat.state().entries.map((e) => e.item.type === "user_message" ? e.item.clientMessageId : undefined)).toEqual([undefined, "first", "second"]);
    h.setEntries([userEntry(1, "ok"), userEntry(2, "ok")]);
    await act(async () => chat.state().syncNow!());
    await act(async () => chat.state().syncNow!());
    expect(chat.state().entries.map((e) => e.item.type === "user_message" ? e.item.clientMessageId : undefined)).toEqual([undefined, undefined, "second"]);
    await chat.switchTo("chat-1", makeHost([]).api);
    expect(chat.state().entries).toHaveLength(0);
  });

  it("isolates pending messages per agentId across chat switches", async () => {
    vi.useFakeTimers();
    const h = makeHost([userEntry(1, "chat-1 msg", { clientMessageId: "m-0" })]);
    const chat = await mountChat(h.api, "chat-1");

    await act(async () => {
      chat.state().addPendingMessage!("chat-1", {
        messageId: "m-only-1",
        text: "only in chat 1",
        timestamp: "2026-12-21T02:00:05.000Z",
      });
    });
    expect(chat.state().entries.some((e) => e.item.type === "user_message" && e.item.clientMessageId === "m-only-1")).toBe(true);

    await chat.switchTo("chat-2");
    expect(chat.state().entries.some((e) => e.item.type === "user_message" && e.item.clientMessageId === "m-only-1")).toBe(false);
  });
});
