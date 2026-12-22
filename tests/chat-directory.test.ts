import { describe, expect, it, vi } from "vitest";
import { listBotChats } from "../client/chat-directory";
import { makeBot } from "./helpers";
vi.mock("react-native", () => ({ Platform: { OS: "web" } }));

const agent = (
  id: string,
  updatedAt: string,
  archivedAt: string | null = null,
  extra: Record<string, unknown> = {},
) => ({ agent: { id, updatedAt, archivedAt, ...extra } });
describe("bot chat directory", () => {
  it("loads all pages, deduplicates live updates and excludes archived chats", async () => {
    const list = vi.fn().mockResolvedValueOnce({ entries: [agent("first", "2026-11-16"), agent("archived", "2026-11-15", "2026-11-16")], pageInfo: { hasMore: true, nextCursor: "next" } })
      .mockResolvedValueOnce({ entries: [agent("first", "2026-11-17"), agent("old", "2026-01-01")], pageInfo: { hasMore: false, nextCursor: null } });
    const abort = new AbortController();
    const result = await listBotChats({ agents: { list } } as never, "bot-x", abort.signal);
    expect(result.map((item) => item.id)).toEqual(["first", "old"]);
    expect(result[0]?.updatedAt).toBe("2026-11-17");
    expect(list.mock.calls[1]?.[0]).toMatchObject({ page: { cursor: "next" }, filter: { labels: { "paseo-bots.bot": "bot-x" }, includeBackground: true }, signal: abort.signal });
  });
  it("does not silently truncate on a broken pagination response", async () => {
    const list = vi.fn().mockResolvedValue({ entries: [], pageInfo: { hasMore: true, nextCursor: "same" } });
    await expect(listBotChats({ agents: { list } } as never, "bot-x")).rejects.toThrow("next page");
    expect(list).toHaveBeenCalledTimes(2);
  });
  it("keeps the newest duplicate and honors an archive observed on a later page", async () => {
    const list = vi.fn().mockResolvedValueOnce({ entries: [agent("live", "2026-11-16"), agent("removed", "2026-11-15")], pageInfo: { hasMore: true, nextCursor: "next" } })
      .mockResolvedValueOnce({ entries: [agent("live", "2026-11-01"), agent("removed", "2026-11-17", "2026-11-17")], pageInfo: { hasMore: false } });
    const result = await listBotChats({ agents: { list } } as never, "bot-x");
    expect(result.map((item) => item.id)).toEqual(["live"]);
    expect(result[0]?.updatedAt).toBe("2026-11-16");
  });
  it("stops before requesting more pages after cancellation", async () => {
    const abort = new AbortController();
    const list = vi.fn().mockImplementation(async () => {
      abort.abort();
      return { entries: [], pageInfo: { hasMore: true, nextCursor: "next" } };
    });
    await expect(listBotChats({ agents: { list } } as never, "bot-x", abort.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("includes unlabeled non-subagent chats in the bot's managed workspace and deduplicates across queries", async () => {
    const workspaces = {
      list: vi.fn(async () => ({
        entries: [
          { id: "wks-bot", background: true, projectRootPath: "/data/Bots", workspaceDirectory: "/data/Bots/bot-x", title: "Inbox" },
          { id: "wks-other", background: true, projectRootPath: "/data/Bots", workspaceDirectory: "/data/Bots/bot-other", title: "Other" },
        ],
      })),
    };
    const list = vi.fn(async ({ filter }: { filter: Record<string, unknown> }) => {
      if (filter.labels) {
        return {
          entries: [
            agent("labeled", "2026-11-16", null, { labels: { "paseo-bots.bot": "bot-x" } }),
          ],
          pageInfo: { hasMore: false },
        };
      }
      expect(filter).toEqual({ workspaceId: "wks-bot", includeBackground: true, excludeSubagents: true });
      return {
        entries: [
          agent("labeled", "2026-11-18", null, { labels: { "paseo-bots.bot": "bot-x" } }),
          agent("unlabeled", "2026-11-17", null, { labels: {} }),
          agent("subagent", "2026-11-19", null, { labels: { "paseo.parent-agent-id": "parent-1" } }),
          agent("internal-agent", "2026-11-19", null, { internal: true, labels: {} }),
          agent("auto-rename", "2026-11-19", null, { labels: { "paseo-bots.helper": "auto-rename" } }),
          agent("unlabeled-archived", "2026-11-19", "2026-11-19", { labels: {} }),
          agent("foreign-bot", "2026-11-19", null, { labels: { "paseo-bots.bot": "bot-other" } }),
        ],
        pageInfo: { hasMore: false },
      };
    });

    const result = await listBotChats({ agents: { list }, workspaces } as never, "bot-x");
    expect(result.map((item) => item.id)).toEqual(["labeled", "unlabeled"]);
    expect(result[0]?.updatedAt).toBe("2026-11-18");
  });

  it("still returns unlabeled workspace chats when all labeled chats are archived or absent", async () => {
    const workspaces = {
      list: vi.fn(async () => ({
        entries: [{ id: "wks-bot", background: true, projectRootPath: "/data/Bots", workspaceDirectory: "/data/Bots/bot-x", title: "Inbox" }],
      })),
    };
    const list = vi.fn(async ({ filter }: { filter: Record<string, unknown> }) => {
      if (filter.labels) {
        return {
          entries: [agent("old-labeled", "2026-11-10", "2026-11-11", { labels: { "paseo-bots.bot": "bot-x" } })],
          pageInfo: { hasMore: false },
        };
      }
      return {
        entries: [agent("paseo-started", "2026-11-17", null, { labels: {} })],
        pageInfo: { hasMore: false },
      };
    });

    const result = await listBotChats({ agents: { list }, workspaces } as never, "bot-x");
    expect(result.map((item) => item.id)).toEqual(["paseo-started"]);
  });

  it("matches only the bot's own workspace when a bot uses a custom cwd", async () => {
    const bot = makeBot({ id: "bot-cwd", name: "RepoBot", cwd: "/projects/app/", chatWorkspace: "background" });
    const workspaces = {
      list: vi.fn(async () => ({
        entries: [
          { id: "wks-bot-bg", background: true, projectRootPath: "/projects/app", workspaceDirectory: "/projects/app", title: "RepoBot" },
          { id: "wks-unrelated-visible", background: false, projectRootPath: "/projects/app", workspaceDirectory: "/projects/app", title: "RepoBot" },
          { id: "wks-other-title", background: true, projectRootPath: "/projects/app", workspaceDirectory: "/projects/app", title: "Other" },
        ],
      })),
    };
    const queriedWorkspaces: string[] = [];
    const list = vi.fn(async ({ filter }: { filter: Record<string, unknown> }) => {
      if (typeof filter.workspaceId === "string") {
        queriedWorkspaces.push(filter.workspaceId);
        return { entries: [agent("from-bot-cwd", "2026-11-17", null, { labels: {} })], pageInfo: { hasMore: false } };
      }
      return { entries: [], pageInfo: { hasMore: false } };
    });

    const result = await listBotChats({ agents: { list }, workspaces } as never, bot.id, undefined, "local", { bot });
    expect(queriedWorkspaces).toEqual(["wks-bot-bg"]);
    expect(result.map((item) => item.id)).toEqual(["from-bot-cwd"]);

    queriedWorkspaces.length = 0;
    const visibleBot = makeBot({ id: "bot-cwd", name: "RepoBot", cwd: "/projects/app", chatWorkspace: "visible" });
    await listBotChats({ agents: { list }, workspaces } as never, visibleBot.id, undefined, "local", { bot: visibleBot });
    expect(queriedWorkspaces).toEqual(["wks-bot-bg", "wks-unrelated-visible"]);
  });

  it("falls back to labeled chats if listing workspaces fails", async () => {
    const workspaces = { list: vi.fn(async () => { throw new Error("offline"); }) };
    const list = vi.fn(async () => ({
      entries: [agent("labeled-only", "2026-11-16", null, { labels: { "paseo-bots.bot": "bot-x" } })],
      pageInfo: { hasMore: false },
    }));

    const result = await listBotChats({ agents: { list }, workspaces } as never, "bot-x");
    expect(result.map((item) => item.id)).toEqual(["labeled-only"]);
  });

  it("runs workspace queries concurrently with the label query", async () => {
    let releaseLabel!: () => void;
    const labelDone = new Promise<void>((resolve) => {
      releaseLabel = resolve;
    });
    const started: string[] = [];
    const list = vi.fn(async ({ filter }: { filter: Record<string, unknown> }) => {
      if (filter.labels) {
        started.push("labels");
        await labelDone;
        return { entries: [agent("labeled", "2026-11-16", null, { labels: { "paseo-bots.bot": "bot-x" } })], pageInfo: { hasMore: false } };
      }
      started.push(String(filter.workspaceId));
      if (started.includes("wks-1") && started.includes("wks-2")) releaseLabel();
      return { entries: [agent(`chat-${String(filter.workspaceId)}`, "2026-11-17", null, { labels: {} })], pageInfo: { hasMore: false } };
    });

    const result = await listBotChats(
      { agents: { list } } as never,
      "bot-x",
      undefined,
      "local",
      { workspaceIds: Promise.resolve(["wks-1", "wks-2"]) },
    );
    expect(started).toContain("labels");
    expect(started).toContain("wks-1");
    expect(started).toContain("wks-2");
    expect(result.map((item) => item.id).sort()).toEqual(["chat-wks-1", "chat-wks-2", "labeled"]);
  });

  it("discovers bot workspaces across multiple paginated workspace pages", async () => {
    const workspaces = {
      list: vi.fn()
        .mockResolvedValueOnce({
          entries: [{ id: "wks-other", background: false, projectRootPath: "/projects/app", workspaceDirectory: "/projects/app", title: "App" }],
          pageInfo: { hasMore: true, nextCursor: "page-2" },
        })
        .mockResolvedValueOnce({
          entries: [{ id: "wks-bot-p2", background: true, projectRootPath: "/data/Bots", workspaceDirectory: "/data/Bots/bot-x", title: "Inbox" }],
          pageInfo: { hasMore: false, nextCursor: null },
        }),
    };
    const list = vi.fn(async ({ filter }: { filter: Record<string, unknown> }) => ({
      entries: filter.workspaceId === "wks-bot-p2"
        ? [agent("from-page-2", "2026-11-17", null, { labels: {} })]
        : [],
      pageInfo: { hasMore: false, nextCursor: null },
    }));

    const result = await listBotChats({ agents: { list }, workspaces } as never, "bot-x");
    expect(workspaces.list).toHaveBeenCalledTimes(2);
    expect(workspaces.list.mock.calls[1]?.[0]).toEqual({ filter: { includeBackground: true }, page: { limit: 200, cursor: "page-2" } });
    expect(result.map((item) => item.id)).toEqual(["from-page-2"]);
  });

  it("merges label and workspace results deterministically when equal updatedAt arrives in reverse order", async () => {
    const run = async (labelFirst: boolean) => {
      let releaseFirst!: () => void;
      const waitFirst = new Promise<void>((resolve) => { releaseFirst = resolve; });
      const list = vi.fn(async ({ filter }: { filter: Record<string, unknown> }) => {
        if (filter.labels) {
          if (!labelFirst) await waitFirst;
          const res = {
            entries: [agent("dup", "2026-11-17T00:00:00Z", null, { title: "from-label", labels: { "paseo-bots.bot": "bot-x" } })],
            pageInfo: { hasMore: false },
          };
          if (labelFirst) releaseFirst();
          return res;
        }
        if (labelFirst) await waitFirst;
        const res = {
          entries: [agent("dup", "2026-11-17T00:00:00Z", "2026-11-17T00:00:00Z", { title: "from-workspace", labels: {} })],
          pageInfo: { hasMore: false },
        };
        if (!labelFirst) releaseFirst();
        return res;
      });
      return listBotChats({ agents: { list } } as never, "bot-x", undefined, "local", { workspaceIds: ["wks-1"] });
    };

    expect(await run(true)).toEqual([]);
    expect(await run(false)).toEqual([]);

    const runTie = async (labelFirst: boolean) => {
      let releaseFirst!: () => void;
      const waitFirst = new Promise<void>((resolve) => { releaseFirst = resolve; });
      const list = vi.fn(async ({ filter }: { filter: Record<string, unknown> }) => {
        if (filter.labels) {
          if (!labelFirst) await waitFirst;
          const res = {
            entries: [agent("tie", "2026-11-17T00:00:00Z", null, { title: "from-label", labels: { "paseo-bots.bot": "bot-x" } })],
            pageInfo: { hasMore: false },
          };
          if (labelFirst) releaseFirst();
          return res;
        }
        if (labelFirst) await waitFirst;
        const res = {
          entries: [agent("tie", "2026-11-17T00:00:00Z", null, { title: "from-workspace", labels: {} })],
          pageInfo: { hasMore: false },
        };
        if (!labelFirst) releaseFirst();
        return res;
      });
      return listBotChats({ agents: { list } } as never, "bot-x", undefined, "local", { workspaceIds: ["wks-1"] });
    };

    expect((await runTie(true))[0]?.title).toBe("from-label");
    expect((await runTie(false))[0]?.title).toBe("from-label");
  });
});
