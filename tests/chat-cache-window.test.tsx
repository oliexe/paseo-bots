import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CACHED_CHAT_WINDOW, cachedChat, trimCachedChat, useChat, type CachedChat, type ChatEntry, type ChatState } from "../client/useChat";
import type { PaseoApi } from "../client/paseo";

const restoreCards = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => restoreCards }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Every fifth entry is a prompt, the rest are replies. */
function entry(seq: number): ChatEntry {
  const prompt = seq % 5 === 0;
  return {
    provider: "claude",
    seqStart: seq,
    seqEnd: seq,
    timestamp: "2026-12-23T10:00:00.000Z",
    item: prompt ? { type: "user_message", text: `prompt ${seq}` } : { type: "assistant_message", text: `reply ${seq}` },
  } as ChatEntry;
}

function history(count: number): ChatEntry[] {
  return Array.from({ length: count }, (_, index) => entry(index));
}

function page(entries: ChatEntry[], hasOlder: boolean) {
  return {
    entries,
    epoch: "e",
    startCursor: entries[0] ? { epoch: "e", seq: entries[0].seqStart } : null,
    endCursor: entries.at(-1) ? { epoch: "e", seq: entries.at(-1)!.seqStart } : null,
    hasOlder,
    hasNewer: false,
    reset: false,
    staleCursor: false,
    gap: false,
    error: null,
    agent: null,
  };
}

function makeHost(all: ChatEntry[]) {
  const refetch = vi.fn(async (options: { direction: string; cursor?: { seq: number }; limit?: number }) => {
    const limit = options.limit ?? 40;
    if (options.direction === "after") return page(all.filter((item) => item.seqStart > options.cursor!.seq), false);
    if (options.direction === "before") {
      const older = all.filter((item) => item.seqStart < options.cursor!.seq);
      const slice = older.slice(-limit);
      return page(slice, older.length > slice.length);
    }
    return page(all.slice(-limit), all.length > limit);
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
  return { api, refetch };
}

let root: ReactTestRenderer | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
});

async function mountChat(api: PaseoApi, agentId: string) {
  let state!: ChatState;
  function Harness({ id, active }: { id: string; active: boolean }) {
    state = useChat(api, id, false, active);
    return null;
  }
  await act(async () => {
    root = create(<Harness id={agentId} active />);
  });
  return {
    state: () => state,
    render: async (id: string, active = true) => {
      await act(async () => {
        root!.update(<Harness id={id} active={active} />);
      });
    },
    loadAll: async () => {
      for (let i = 0; i < 20 && state.hasOlder; i++) {
        await act(async () => {
          state.loadOlder();
        });
      }
    },
  };
}

describe("trimCachedChat", () => {
  const chat = (count: number): CachedChat => {
    const entries = history(count);
    return { entries, agent: null, hasOlder: false, startCursor: { epoch: "e", seq: 0 }, endCursor: { epoch: "e", seq: count - 1 } } as CachedChat;
  };

  it("leaves a chat within the window untouched", () => {
    const small = chat(CACHED_CHAT_WINDOW);
    expect(trimCachedChat(small)).toBe(small);
  });

  it("keeps the recent window from its first prompt and moves the start cursor to it", () => {
    const trimmed = trimCachedChat(chat(417));
    expect(trimmed.entries.length).toBeLessThanOrEqual(CACHED_CHAT_WINDOW);
    expect(trimmed.entries[0]!.item.type).toBe("user_message");
    expect(trimmed.entries.at(-1)!.seqStart).toBe(416);
    expect(trimmed.startCursor).toEqual({ epoch: "e", seq: trimmed.entries[0]!.seqStart });
    expect(trimmed.endCursor).toEqual({ epoch: "e", seq: 416 });
    expect(trimmed.hasOlder).toBe(true);
    expect(trimCachedChat(trimmed)).toBe(trimmed);
  });

  it("cuts at the window edge when no prompt falls inside it", () => {
    const entries = history(300).map((item) => ({ ...item, item: { type: "assistant_message", text: "x" } })) as ChatEntry[];
    const trimmed = trimCachedChat({ entries, agent: null, hasOlder: false, startCursor: { epoch: "e", seq: 0 }, endCursor: { epoch: "e", seq: 299 } } as CachedChat);
    expect(trimmed.entries).toHaveLength(CACHED_CHAT_WINDOW);
  });

  it("keeps everything when there is no cursor to load older history from", () => {
    const noCursor = { ...chat(300), startCursor: null };
    expect(trimCachedChat(noCursor)).toBe(noCursor);
  });
});

describe("useChat cached window (#110)", () => {
  it("opens a long chat at its recent window after switching back, and older history still loads", async () => {
    const all = history(400);
    const h = makeHost(all);
    const chat = await mountChat(h.api, "long");
    await chat.loadAll();
    expect(chat.state().entries).toHaveLength(400);

    await chat.render("other");
    // Still the full history while away, so nothing is lost until the chat is opened again.
    expect(cachedChat(h.api, "long")?.entries).toHaveLength(400);

    await chat.render("long");
    const reopened = chat.state();
    expect(reopened.entries.length).toBeLessThanOrEqual(CACHED_CHAT_WINDOW);
    expect(reopened.entries.at(-1)!.seqStart).toBe(399);
    expect(reopened.entries[0]!.item.type).toBe("user_message");
    expect(reopened.hasOlder).toBe(true);

    const before = reopened.entries.length;
    await act(async () => {
      chat.state().loadOlder();
    });
    expect(chat.state().entries.length).toBe(before + 40);
    expect(chat.state().entries[0]!.seqStart).toBe(reopened.entries[0]!.seqStart - 40);
  });

  it("keeps all loaded history when the same chat only goes inactive and back", async () => {
    const h = makeHost(history(400));
    const chat = await mountChat(h.api, "long");
    await chat.loadAll();
    await chat.render("long", false);
    await chat.render("long", true);
    expect(chat.state().entries).toHaveLength(400);
  });
});
