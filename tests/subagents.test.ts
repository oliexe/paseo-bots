import { describe, expect, it, vi } from "vitest";
import { listChatSubagents, sortSubagents } from "../client/chat-directory";
import { canStopSubagent, isDetachedSubagent, subagentModelLabel, summarizeSubagents } from "../client/chat/subagents-logic";
import type { PaseoAgent } from "../client/paseo";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));

function makeAgent(
  id: string,
  overrides: Partial<PaseoAgent> = {},
): PaseoAgent {
  return {
    id,
    title: id,
    status: "idle",
    updatedAt: "2026-12-16T00:00:00Z",
    createdAt: "2026-12-16T00:00:00Z",
    archivedAt: null,
    internal: false,
    pendingPermissions: [],
    requiresAttention: false,
    attentionReason: null,
    provider: "codex",
    model: "gpt-5.4",
    labels: { "paseo.parent-agent-id": "parent-1" },
    ...overrides,
  } as unknown as PaseoAgent;
}

/** Answers parent-label queries from `parent` and report-to-chat queries from `reports`, page by page. */
type ListFn = (options: unknown) => Promise<unknown>;
function routedList(parent: ListFn, reports?: ListFn) {
  return vi.fn((options: { filter: { labels: Record<string, string> } }) =>
    options.filter.labels["paseo-bots.report-to-chat"]
      ? (reports?.(options) ?? Promise.resolve({ entries: [], pageInfo: { hasMore: false, nextCursor: null } }))
      : parent(options));
}

describe("listChatSubagents", () => {
  it("queries with parent label + includeBackground and filters non-subagent records", async () => {
    const parent = vi
      .fn()
      .mockResolvedValueOnce({
        entries: [
          { agent: makeAgent("done-new", { status: "idle", updatedAt: "2026-12-16T03:00:00Z", background: true } as Partial<PaseoAgent>) },
          { agent: makeAgent("helper", { labels: { "paseo.parent-agent-id": "parent-1", "paseo-bots.helper": "auto-rename" } }) },
          { agent: makeAgent("internal-child", { internal: true }) },
          { agent: makeAgent("parent-1") },
        ],
        pageInfo: { hasMore: true, nextCursor: "page-2" },
      })
      .mockResolvedValueOnce({
        entries: [
          { agent: makeAgent("working", { status: "running", updatedAt: "2026-12-16T01:00:00Z" }) },
          { agent: makeAgent("archived", { status: "running", archivedAt: "2026-12-16T02:00:00Z" }) },
          { agent: makeAgent("waiting", { status: "idle", waitingOn: 1, updatedAt: "2026-12-16T02:00:00Z" } as Partial<PaseoAgent>) },
        ],
        pageInfo: { hasMore: false, nextCursor: null },
      });
    const list = routedList(parent);

    const result = await listChatSubagents({ agents: { list } } as never, "parent-1");
    expect(result.map((agent) => agent.id)).toEqual(["working", "waiting", "done-new"]);
    expect(parent.mock.calls[0]?.[0]).toMatchObject({
      filter: { labels: { "paseo.parent-agent-id": "parent-1" }, includeBackground: true },
    });
    expect(parent.mock.calls[1]?.[0]).toMatchObject({
      page: { cursor: "page-2" },
    });
  });

  it("excludes subagents archived on a later page", async () => {
    const parent = vi
      .fn()
      .mockResolvedValueOnce({
        entries: [{ agent: makeAgent("late-archive", { updatedAt: "2026-12-16T01:00:00Z" }) }],
        pageInfo: { hasMore: true, nextCursor: "page-2" },
      })
      .mockResolvedValueOnce({
        entries: [{ agent: makeAgent("late-archive", { updatedAt: "2026-12-16T02:00:00Z", archivedAt: "2026-12-16T02:00:00Z" }) }],
        pageInfo: { hasMore: false, nextCursor: null },
      });

    expect(await listChatSubagents({ agents: { list: routedList(parent) } } as never, "parent-1")).toEqual([]);
  });

  it("includes delegated project agents after they were detached (#126)", async () => {
    const reportsLabel = (extra: Record<string, string> = {}) => ({ labels: { "paseo-bots.report-to-chat": "parent-1", ...extra } });
    const parent = vi.fn().mockResolvedValue({
      entries: [{ agent: makeAgent("attached", { ...reportsLabel({ "paseo.parent-agent-id": "parent-1" }), updatedAt: "2026-12-16T01:00:00Z" }) }],
      pageInfo: { hasMore: false, nextCursor: null },
    });
    const reports = vi.fn().mockResolvedValue({
      entries: [
        { agent: makeAgent("attached", { ...reportsLabel({ "paseo.parent-agent-id": "parent-1" }), updatedAt: "2026-12-16T01:00:00Z" }) },
        { agent: makeAgent("detached", { ...reportsLabel(), status: "running" }) },
        { agent: makeAgent("bot-chat", reportsLabel({ "paseo-bots.bot": "other" })) },
        { agent: makeAgent("gone", { ...reportsLabel(), archivedAt: "2026-12-16T02:00:00Z" }) },
      ],
      pageInfo: { hasMore: false, nextCursor: null },
    });
    const result = await listChatSubagents({ agents: { list: routedList(parent, reports) } } as never, "parent-1");
    expect(result.map((agent) => agent.id)).toEqual(["detached", "attached"]);
    expect(reports.mock.calls[0]?.[0]).toMatchObject({ filter: { labels: { "paseo-bots.report-to-chat": "parent-1" }, includeBackground: true } });
    expect(result.map(isDetachedSubagent)).toEqual([true, false]);
  });

  it("sorts subagents by urgency rank and then latest updatedAt", () => {
    const sorted = sortSubagents([
      makeAgent("done-old", { updatedAt: "2026-12-16T01:00:00Z" }),
      makeAgent("done-new", { updatedAt: "2026-12-16T05:00:00Z" }),
      makeAgent("failed", { status: "error", updatedAt: "2026-12-16T02:00:00Z" }),
      makeAgent("attention", { requiresAttention: true, updatedAt: "2026-12-16T04:00:00Z" }),
      makeAgent("running", { status: "running", updatedAt: "2026-12-16T02:00:00Z" }),
      makeAgent("needs-input", { pendingPermissions: [{}] as never, updatedAt: "2026-12-16T00:30:00Z" }),
      makeAgent("waiting", { waitingOn: 2, updatedAt: "2026-12-16T03:00:00Z" } as Partial<PaseoAgent>),
    ]);
    expect(sorted.map((agent) => agent.id)).toEqual([
      "needs-input",
      "failed",
      "running",
      "waiting",
      "attention",
      "done-new",
      "done-old",
    ]);
  });
});

describe("subagents-logic", () => {
  it("summarizes totals, aggregate bucket, and active counts", () => {
    expect(summarizeSubagents([])).toEqual({ total: 0, bucket: "done", counts: [] });
    expect(
      summarizeSubagents([
        { status: "idle" },
        { status: "running" },
        { status: "idle", waitingOn: 1 },
        { status: "error" },
      ]),
    ).toEqual({
      total: 4,
      bucket: "failed",
      counts: [
        { bucket: "failed", count: 1 },
        { bucket: "running", count: 1 },
        { bucket: "waiting", count: 1 },
      ],
    });
  });

  it("extracts model or provider fallback subtitle and stoppable state", () => {
    expect(subagentModelLabel({ provider: "codex", model: "  claude-haiku-4-5  " })).toBe("claude-haiku-4-5");
    expect(subagentModelLabel({ provider: "claude", model: "   " })).toBe("claude");
    expect(subagentModelLabel({ provider: "", model: null })).toBeNull();
    expect(canStopSubagent({ status: "running" })).toBe(true);
    expect(canStopSubagent({ status: "initializing" })).toBe(true);
    expect(canStopSubagent({ status: "idle" })).toBe(false);
    expect(canStopSubagent({ status: "error" })).toBe(false);
  });
});
