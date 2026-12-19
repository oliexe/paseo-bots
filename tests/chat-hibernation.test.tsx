import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useChat, type ChatState } from "../client/useChat";
import type { PaseoApi } from "../client/paseo";

const restoreCards = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => restoreCards }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const entry = (seq: number, type = "assistant_message", text = `item ${seq}`) => ({
  provider: "claude",
  seqStart: seq,
  seqEnd: seq,
  timestamp: "2026-11-15T12:00:00Z",
  item: { type, text },
});

type Page = ReturnType<typeof page>;
function page(entries: ReturnType<typeof entry>[], options: { error?: string | null } = {}) {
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
    error: options.error ?? null,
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

function host(initial: ReturnType<typeof entry>[]) {
  let entries = initial;
  let error: string | null = null;
  let timelineListener: ((event: unknown) => void) | null = null;
  let timelineUnsubscribed = 0;
  let agentUnsubscribed = 0;
  const refetch = vi.fn(async (options: { direction: string; cursor?: { seq: number } }): Promise<Page> => {
    if (error) return page([], { error });
    if (options.direction === "after") {
      return page(entries.filter((item) => item.seqEnd > options.cursor!.seq));
    }
    return page(entries.slice(-40));
  });
  const timelineSubscribe = vi.fn((listener: (event: unknown) => void) => {
    timelineListener = listener;
    return () => {
      timelineUnsubscribed += 1;
      if (timelineListener === listener) timelineListener = null;
    };
  });
  const agentSubscribe = vi.fn(() => () => {
    agentUnsubscribed += 1;
  });
  const refresh = vi.fn(async () => null);
  const handle = {
    current: () => null,
    subscribe: agentSubscribe,
    refresh,
    timeline: { subscribe: timelineSubscribe, refetch },
  };
  const api = { agents: { ref: () => handle } } as unknown as PaseoApi;
  return {
    api,
    handle,
    refetch,
    timelineSubscribe,
    agentSubscribe,
    refresh,
    setError(next: string | null) {
      error = next;
    },
    get timelineUnsubscribed() {
      return timelineUnsubscribed;
    },
    get agentUnsubscribed() {
      return agentUnsubscribed;
    },
  };
}

async function mountChat(api: PaseoApi, active: boolean) {
  let state!: ChatState;
  let renders = 0;
  function Harness({ active: isActive }: { active: boolean }) {
    renders += 1;
    state = useChat(api, "chat", true, isActive);
    return null;
  }
  await act(async () => {
    root = create(<Harness active={active} />);
  });
  return {
    state: () => state,
    renders: () => renders,
    setActive: async (next: boolean) => {
      await act(async () => {
        root!.update(<Harness active={next} />);
      });
    },
  };
}

describe("useChat hibernation", () => {
  it("does no polling or subscribing while inactive, then resumes and keeps state across toggles", async () => {
    vi.useFakeTimers();
    const h = host([entry(1, "user_message", "hello")]);
    const chat = await mountChat(h.api, false);

    expect(h.timelineSubscribe).not.toHaveBeenCalled();
    expect(h.agentSubscribe).not.toHaveBeenCalled();
    expect(h.refresh).not.toHaveBeenCalled();
    expect(h.refetch).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(h.refetch).not.toHaveBeenCalled();

    await chat.setActive(true);
    expect(h.timelineSubscribe).toHaveBeenCalledTimes(1);
    expect(h.agentSubscribe).toHaveBeenCalledTimes(1);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.refetch).toHaveBeenCalledTimes(1);
    expect(h.refetch.mock.calls[0]![0].direction).toBe("tail");
    expect(chat.state().entries).toHaveLength(1);

    await chat.setActive(false);
    expect(h.timelineUnsubscribed).toBe(1);
    expect(h.agentUnsubscribed).toBe(1);
    const before = h.refetch.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(h.refetch).toHaveBeenCalledTimes(before);
    expect(chat.state().entries).toHaveLength(1);
    expect(chat.state().loading).toBe(false);

    await chat.setActive(true);
    expect(h.timelineSubscribe).toHaveBeenCalledTimes(2);
    expect(h.agentSubscribe).toHaveBeenCalledTimes(2);
    expect(h.refresh).toHaveBeenCalledTimes(2);
    expect(h.refetch.mock.calls.at(-1)![0].direction).toBe("after");
    expect(chat.state().entries).toHaveLength(1);
  });

  it("does not produce a new state or re-render on empty after polls", async () => {
    vi.useFakeTimers();
    const h = host([entry(1, "user_message", "hello")]);
    const chat = await mountChat(h.api, true);
    const rendersBefore = chat.renders();
    const entriesBefore = chat.state().entries;
    const requestsBefore = h.refetch.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    expect(h.refetch.mock.calls.length).toBe(requestsBefore + 1);
    expect(h.refetch.mock.calls.at(-1)![0].direction).toBe("after");
    expect(chat.renders()).toBe(rendersBefore);
    expect(chat.state().entries).toBe(entriesBefore);
  });

  it("preserves existing entries on deactivation without an extra state update", async () => {
    vi.useFakeTimers();
    const h = host([entry(1, "user_message", "hello")]);
    const chat = await mountChat(h.api, true);
    const entries = chat.state().entries;
    const rendersBefore = chat.renders();

    await chat.setActive(false);
    expect(chat.state().entries).toBe(entries);
    expect(chat.state().loading).toBe(false);
    expect(chat.renders()).toBe(rendersBefore + 1);
  });

  it.each(["Agent not found", "AgentNotFoundError: gone"])("stops 3s polling after a permanent error (%s) until retry()", async (errorText) => {
    vi.useFakeTimers();
    const h = host([entry(1, "user_message", "hello")]);
    h.setError(errorText);
    const chat = await mountChat(h.api, true);

    expect(h.refetch).toHaveBeenCalledTimes(1);
    expect(chat.state().error).toContain(errorText);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_500);
    });
    expect(h.refetch).toHaveBeenCalledTimes(1);

    h.setError(null);
    await act(async () => {
      chat.state().retry();
    });
    expect(h.refetch).toHaveBeenCalledTimes(2);
    expect(h.refetch.mock.calls[1]![0].direction).toBe("tail");
    expect(chat.state().error).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    expect(h.refetch.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
