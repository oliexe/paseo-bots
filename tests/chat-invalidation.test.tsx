import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOT_LABEL } from "../shared/bot";
import { PARENT_AGENT_LABEL } from "../shared/chat";
import { useChatInvalidation } from "../client/data";
import { observeChatActivity } from "../client/chat-activity";

const state = vi.hoisted(() => ({ paseo: null as unknown, queryClient: null as unknown }));
vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("@getpaseo/plugin/client", () => ({
  getPaseoClient: () => null,
  usePaseo: () => state.paseo,
  useHosts: () => [],
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: vi.fn(),
  useQueryClient: () => state.queryClient,
}));
vi.mock("../client/chat-activity", () => ({ observeChatActivity: vi.fn(() => "2026-01-01T00:00:00Z") }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReactTestRenderer | undefined;
beforeEach(() => {
  vi.mocked(observeChatActivity).mockReset();
  vi.mocked(observeChatActivity).mockReturnValue("2026-01-01T00:00:00Z");
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  vi.useRealTimers();
});

function makePaseo() {
  let listener: ((update: unknown) => void) | null = null;
  const unsubscribe = vi.fn(() => {
    listener = null;
  });
  const release = vi.fn(async () => {});
  const subscribe = vi.fn((next: (update: unknown) => void) => {
    listener = next;
    return unsubscribe;
  });
  const list = vi.fn(async () => ({ subscription: { release } }));
  const ref = vi.fn(() => ({ address: { serverId: "srv-1" } }));
  return { paseo: { agents: { subscribe, list, ref } }, emit: (update: unknown) => listener?.(update), subscribe, list, unsubscribe, release, ref };
}

function setup(seed: Array<[readonly unknown[], unknown]> = []) {
  const p = makePaseo();
  state.paseo = p.paseo;
  const cache = new Map<string, unknown>();
  for (const [key, value] of seed) cache.set(JSON.stringify(key), value);
  const invalidateQueries = vi.fn(async (_options: { queryKey?: readonly unknown[] }) => {});
  const getQueryData = vi.fn((key: readonly unknown[]) => cache.get(JSON.stringify(key)));
  const setQueryData = vi.fn((key: readonly unknown[], updater: unknown) => {
    const id = JSON.stringify(key);
    const previous = cache.get(id);
    const next = typeof updater === "function" ? (updater as (current: unknown) => unknown)(previous) : updater;
    cache.set(id, next);
    return next;
  });
  state.queryClient = { invalidateQueries, getQueryData, setQueryData };
  return { ...p, invalidateQueries, getQueryData, setQueryData, cache };
}

const agent = (overrides: Record<string, unknown> = {}) => ({
  id: "agent-1",
  updatedAt: "2026-01-01T00:00:00Z",
  status: "running",
  labels: {},
  internal: false,
  ...overrides,
});
const upsert = (overrides: Record<string, unknown> = {}) => ({ kind: "upsert", agent: agent(overrides) });
const cachedAgent = (overrides: Record<string, unknown> = {}) => ({
  id: "chat-1",
  title: "Chat",
  status: "idle",
  updatedAt: "2026-01-01T00:00:00Z",
  createdAt: "2026-01-01T00:00:00Z",
  requiresAttention: false,
  attentionReason: null,
  archivedAt: null,
  pendingPermissions: [],
  labels: {},
  internal: false,
  ...overrides,
});

function Harness({ enabled = true }: { enabled?: boolean }) {
  useChatInvalidation(enabled);
  return null;
}

describe("useChatInvalidation", () => {
  it("shares one subscription and list request between mounted callers, then releases after the last unmounts", async () => {
    const p = setup();
    await act(async () => {
      root = create(
        <>
          <Harness />
          <Harness />
        </>,
      );
    });
    expect(p.subscribe).toHaveBeenCalledTimes(1);
    expect(p.list).toHaveBeenCalledTimes(1);
    expect(p.list).toHaveBeenCalledWith({ filter: { includeBackground: true }, page: { limit: 1 }, subscribe: {} });

    await act(async () => root!.unmount());
    root = undefined;
    expect(p.unsubscribe).toHaveBeenCalledTimes(1);
    expect(p.release).toHaveBeenCalledTimes(1);
  });

  it("does not subscribe while disabled and starts once enabled", async () => {
    const p = setup();
    await act(async () => {
      root = create(<Harness enabled={false} />);
    });
    expect(p.subscribe).not.toHaveBeenCalled();
    expect(p.list).not.toHaveBeenCalled();
    await act(async () => {
      root!.update(<Harness enabled />);
    });
    expect(p.subscribe).toHaveBeenCalledTimes(1);
    expect(p.list).toHaveBeenCalledTimes(1);
  });

  it("invalidates only the bot or parent chat key from labels, and ignores internal agents", async () => {
    vi.useFakeTimers();
    const p = setup();
    await act(async () => {
      root = create(<Harness />);
    });

    await act(async () => {
      p.emit(upsert({ labels: { [BOT_LABEL]: "bot-a" } }));
      await vi.advanceTimersByTimeAsync(1_499);
    });
    expect(p.invalidateQueries).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(p.invalidateQueries.mock.calls).toEqual([[{ queryKey: ["paseo-bots", "chats", "srv-1", "bot-a"] }]]);
    expect(observeChatActivity).toHaveBeenCalledWith("srv-1", expect.objectContaining({ id: "agent-1" }));

    await act(async () => {
      p.emit(upsert({ labels: { [PARENT_AGENT_LABEL]: "parent-1" } }));
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(p.invalidateQueries.mock.calls.at(-1)).toEqual([{ queryKey: ["paseo-bots", "subagents", "srv-1", "parent-1"] }]);

    await act(async () => {
      p.emit(upsert({ internal: true }));
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(p.invalidateQueries).toHaveBeenCalledTimes(2);
  });

  it("batches and deduplicates rapid updates, broadening unlabeled and remove updates", async () => {
    vi.useFakeTimers();
    const p = setup();
    await act(async () => {
      root = create(<Harness />);
    });

    await act(async () => {
      p.emit(upsert({ labels: { [BOT_LABEL]: "bot-a" } }));
      p.emit(upsert({ labels: { [BOT_LABEL]: "bot-a" } }));
      p.emit(upsert({ labels: { [BOT_LABEL]: "bot-b" } }));
      p.emit(upsert({ labels: { [PARENT_AGENT_LABEL]: "parent-1" } }));
      p.emit(upsert({ internal: true }));
      p.emit(upsert());
      p.emit({ kind: "remove", agentId: "agent-1" });
      await vi.advanceTimersByTimeAsync(1_499);
    });
    expect(p.invalidateQueries).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    const keys = p.invalidateQueries.mock.calls.map(([options]) => JSON.stringify(options?.queryKey));
    expect(keys).toHaveLength(2);
    expect(new Set(keys)).toEqual(
      new Set([
        JSON.stringify(["paseo-bots", "chats"]),
        JSON.stringify(["paseo-bots", "subagents"]),
      ]),
    );
    expect(observeChatActivity).toHaveBeenCalledTimes(6);
  });

  it("patches an existing bot chat in memory without invalidating, and skips identical updates", async () => {
    vi.useFakeTimers();
    const key = ["paseo-bots", "chats", "srv-1", "bot-a"] as const;
    const p = setup([
      [
        key,
        [
          cachedAgent({ id: "chat-1", title: "Old", activityAt: "2026-01-01T00:00:00Z" }),
          cachedAgent({ id: "chat-2", title: "Other", activityAt: "2026-02-01T00:00:00Z" }),
        ],
      ],
    ]);
    await act(async () => {
      root = create(<Harness />);
    });
    vi.mocked(observeChatActivity).mockReturnValue("2026-03-01T00:00:00Z");

    await act(async () => {
      p.emit(upsert({ id: "chat-1", title: "Updated", status: "running", labels: { [BOT_LABEL]: "bot-a" } }));
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(p.invalidateQueries).not.toHaveBeenCalled();
    expect(p.setQueryData).toHaveBeenCalledTimes(1);
    expect(p.setQueryData.mock.calls[0]![0]).toEqual(key);
    const patched = p.setQueryData.mock.calls[0]![1] as Array<{ id: string; title: string; status: string; activityAt: string }>;
    expect(patched.map((chat) => chat.id)).toEqual(["chat-1", "chat-2"]);
    expect(patched[0]).toMatchObject({ id: "chat-1", title: "Updated", status: "running", activityAt: "2026-03-01T00:00:00Z" });

    await act(async () => {
      p.emit(upsert({ id: "chat-1", title: "Updated", status: "running", labels: { [BOT_LABEL]: "bot-a" } }));
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(p.setQueryData).toHaveBeenCalledTimes(1);
    expect(p.invalidateQueries).not.toHaveBeenCalled();
  });

  it("invalidates a new bot chat and both lists when an agent is removed", async () => {
    vi.useFakeTimers();
    const key = ["paseo-bots", "chats", "srv-1", "bot-a"] as const;
    const p = setup([[key, [cachedAgent({ activityAt: "2026-01-01T00:00:00Z" })]]]);
    await act(async () => {
      root = create(<Harness />);
    });

    await act(async () => {
      p.emit(upsert({ id: "chat-new", labels: { [BOT_LABEL]: "bot-a" } }));
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(p.setQueryData).not.toHaveBeenCalled();
    expect(p.invalidateQueries.mock.calls).toEqual([[{ queryKey: key }]]);

    p.invalidateQueries.mockClear();
    await act(async () => {
      p.emit({ kind: "remove", agentId: "chat-1" });
      await vi.advanceTimersByTimeAsync(1_500);
    });
    const keys = p.invalidateQueries.mock.calls.map(([options]) => options?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        ["paseo-bots", "chats"],
        ["paseo-bots", "subagents"],
      ]),
    );
    expect(keys).toHaveLength(2);
  });

  it("patches cached subagents, removes archived ones, and invalidates newly added ones", async () => {
    vi.useFakeTimers();
    const key = ["paseo-bots", "subagents", "srv-1", "parent-1"] as const;
    const p = setup([
      [
        key,
        [
          cachedAgent({ id: "sub-1", title: "Sub", status: "idle" }),
          cachedAgent({ id: "sub-2", title: "Busy", status: "running", updatedAt: "2026-02-01T00:00:00Z" }),
        ],
      ],
    ]);
    await act(async () => {
      root = create(<Harness />);
    });

    await act(async () => {
      p.emit(upsert({ id: "sub-1", title: "Renamed", status: "idle", labels: { [PARENT_AGENT_LABEL]: "parent-1" } }));
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(p.invalidateQueries).not.toHaveBeenCalled();
    expect(p.setQueryData).toHaveBeenCalledTimes(1);
    expect(p.setQueryData.mock.calls[0]![0]).toEqual(key);
    const sorted = p.setQueryData.mock.calls[0]![1] as Array<{ id: string; title: string }>;
    expect(sorted.map((subagent) => subagent.id)).toEqual(["sub-2", "sub-1"]);
    expect(sorted[1]).toMatchObject({ id: "sub-1", title: "Renamed" });

    await act(async () => {
      p.emit(upsert({ id: "sub-2", archivedAt: "2026-03-01T00:00:00Z", labels: { [PARENT_AGENT_LABEL]: "parent-1" } }));
      await vi.advanceTimersByTimeAsync(1_500);
    });
    const remaining = p.getQueryData(key) as Array<{ id: string }>;
    expect(remaining.map((subagent) => subagent.id)).toEqual(["sub-1"]);
    expect(p.invalidateQueries).not.toHaveBeenCalled();

    await act(async () => {
      p.emit(upsert({ id: "sub-3", labels: { [PARENT_AGENT_LABEL]: "parent-1" } }));
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(p.invalidateQueries.mock.calls).toEqual([[{ queryKey: key }]]);
  });
});
