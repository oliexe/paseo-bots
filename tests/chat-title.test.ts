import { execFile } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { ChatControls } from "../server/chat-controls";
import { chatExcerpt, cleanTitle, runTitleCli, suggestChatTitle, TITLE_TIMEOUT_MS, titleMessages } from "../server/chat-title";
import { BOT_LABEL, DEFAULT_AUTO_RENAME } from "../shared/bot";
import { autoRenameModelLabel } from "../shared/chat";
import { MAX_CHAT_TITLE_CHARS } from "../shared/rpc";
import { fakeHost, makeBot } from "./helpers";

vi.mock("node:child_process", () => ({ execFile: vi.fn() }));

function fakePaseo(options: {
  agent?: { id: string; cwd: string; labels: Record<string, string>; workspaceId?: string };
  workspaces?: Record<string, { id: string; background?: boolean; projectRootPath: string; workspaceDirectory?: string; title?: string | null }>;
  entries?: { item: { type: string; text?: string; name?: string } }[];
  waitForFinish?: () => Promise<{ status: "idle" | "error" | "permission" | "timeout"; lastMessage: string | null; error: string | null; final: null }>;
} = {}) {
  const create = vi.fn(async (input: { agentId: string; config: { provider: string; systemPrompt?: string }; cwd: string; prompt?: string; background?: boolean; labels?: Record<string, string> }) => ({
    id: input.agentId,
    waitForFinish: options.waitForFinish ?? (async () => ({ status: "idle" as const, lastMessage: '"Q3 launch plan"', error: null, final: null })),
  }));
  const archive = vi.fn(async () => ({ archivedAt: "2026-09-27T00:00:00.000Z" }));
  const agent = options.agent ?? { id: "chat-1", cwd: "/bots/inbox", labels: { [BOT_LABEL]: "bot-1" } };
  const entries = options.entries ?? [
    { item: { type: "user_message", text: "Plan Q3 launch" } },
    { item: { type: "tool_call", name: "search" } },
    { item: { type: "assistant_message", text: "Here is the Q3 plan." } },
  ];
  const paseo = {
    agents: {
      ref: vi.fn((id: string) => ({
        refresh: async () => (id === agent.id ? { agent, project: null } : null),
        timeline: {
          refetch: async () => ({ entries, hasOlder: false, startCursor: null, endCursor: null, error: null }),
        },
        archive,
      })),
      create,
    },
    ...(options.workspaces
      ? {
          workspaces: {
            ref: vi.fn((id: string) => ({
              refresh: async () => options.workspaces?.[id] ?? null,
            })),
          },
        }
      : {}),
    providers: {
      snapshot: async () => ({ entries: [{ provider: "claude", models: [{ id: "haiku", isDefault: true }] }] }),
    },
  };
  return { paseo, create, archive };
}

describe("chat title", () => {
  it("extracts user and assistant messages and builds a bounded excerpt", () => {
    const kept = titleMessages([
      { type: "user_message", text: "  Hello  " },
      { type: "tool_call", text: "ignored" },
      { type: "assistant_message", text: "   " },
      { type: "assistant_message", text: "Hi there" },
    ]);
    expect(kept).toEqual([
      { role: "user", text: "Hello" },
      { role: "assistant", text: "Hi there" },
    ]);

    const twelve = Array.from({ length: 12 }, (_, index) => ({
      role: (index % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      text: index === 0 ? "```ts\nconst x = 1;\n```\n" + "a".repeat(2_000) : `msg ${index}`,
    }));
    const lines = chatExcerpt(twelve).split("\n");
    expect(lines).toHaveLength(9);
    expect(lines[0]).toBe(`User: [code] ${"a".repeat(593)}…`);
    expect(lines[4]).toBe("[… 4 messages skipped …]");
    expect(lines[8]).toBe("Assistant: msg 11");
    expect(chatExcerpt([{ role: "user", text: "b".repeat(2_000) }])).toBe(`User: ${"b".repeat(600)}…`);
  });

  it("cleans labels, markdown, quotes and overly long lines from titles", () => {
    expect(cleanTitle('**Title:** "Q3 launch plan."')).toBe("Q3 launch plan");
    expect(cleanTitle("Here's a title:\n\n# 배포 파이프라인 정리\nextra")).toBe("배포 파이프라인 정리");
    expect(cleanTitle("x".repeat(300))).toHaveLength(MAX_CHAT_TITLE_CHARS);
  });

  it("runs a CLI via execFile with stdin prompt and no shell", async () => {
    const stdin = { on: vi.fn(), end: vi.fn() };
    vi.mocked(execFile).mockReset().mockImplementation((_file, _args, _options, callback) => {
      (callback as (error: Error | null, stdout: string, stderr: string) => void)(null, "Q3 plan\n", "");
      return { stdin } as never;
    });

    await expect(runTitleCli("codex", "gpt-5.1-codex-mini", "PROMPT")).resolves.toBe("Q3 plan\n");

    const [file, args, options] = vi.mocked(execFile).mock.calls[0]!;
    expect(file).toBe("codex");
    const list = args as string[];
    const modelFlag = list.indexOf("--model");
    expect(modelFlag).toBeGreaterThanOrEqual(0);
    expect(list[modelFlag + 1]).toBe("gpt-5.1-codex-mini");
    expect(list.at(-1)).toBe("-");
    expect(list).not.toContain("PROMPT");
    expect(stdin.end).toHaveBeenCalledWith("PROMPT");
    expect(options).toMatchObject({ timeout: TITLE_TIMEOUT_MS });
    expect(options).not.toHaveProperty("shell");
  });

  it("reports missing PATH binaries and rejects invalid model names before spawning", async () => {
    vi.mocked(execFile).mockReset().mockImplementation((_file, _args, _options, callback) => {
      const error = Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" });
      (callback as (error: Error | null, stdout: string, stderr: string) => void)(error, "", "");
      return { stdin: { on: vi.fn(), end: vi.fn() } } as never;
    });

    await expect(runTitleCli("codex", "", "PROMPT")).rejects.toThrow(/PATH/);

    vi.mocked(execFile).mockClear();
    await expect(runTitleCli("codex", "--yolo", "PROMPT")).rejects.toThrow(/isn't a model name/);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("titles a chat through a temporary Paseo agent and deletes it after", async () => {
    const { paseo, create } = fakePaseo();
    const host = fakeHost([makeBot({ provider: "claude", model: null })]);
    const daemon = { deleteAgent: vi.fn(async () => {}) };

    const title = await suggestChatTitle({ host, paseo: paseo as never, daemon, agentId: "chat-1" });

    expect(title).toBe("Q3 launch plan");
    expect(create).toHaveBeenCalledTimes(1);
    const createInput = create.mock.calls[0]![0];
    expect(createInput.background).toBe(true);
    // Only the helper label: never BOT_LABEL, and the bot's chat lists skip helpers in its workspace.
    expect(createInput.labels).toEqual({ "paseo-bots.helper": "auto-rename" });
    expect(createInput.config.provider).toBe("claude/haiku");
    expect(createInput.cwd).toBe("/bots/inbox");
    expect(daemon.deleteAgent).toHaveBeenCalledWith(createInput.agentId);
  });

  it("still deletes the temporary Paseo agent when waiting times out", async () => {
    const { paseo, create } = fakePaseo({
      waitForFinish: async () => ({ status: "timeout", lastMessage: null, error: null, final: null }),
    });
    const host = fakeHost([makeBot({ provider: "claude", model: null })]);
    const daemon = { deleteAgent: vi.fn(async () => {}) };

    await expect(suggestChatTitle({ host, paseo: paseo as never, daemon, agentId: "chat-1" })).rejects.toThrow(/45 seconds/);
    expect(daemon.deleteAgent).toHaveBeenCalledWith(create.mock.calls[0]![0].agentId);
  });

  it("titles an unlabeled chat in a bot's dedicated workspace", async () => {
    const { paseo, create } = fakePaseo({
      agent: { id: "chat-unlabeled", cwd: "/data/Bots/bot-1", workspaceId: "wks-1", labels: {} },
      workspaces: {
        "wks-1": { id: "wks-1", background: true, projectRootPath: "/data/Bots", workspaceDirectory: "/data/Bots/bot-1", title: "Inbox" },
      },
    });
    const host = fakeHost([makeBot({ id: "bot-1", name: "Inbox", provider: "claude", model: null })]);
    const daemon = { deleteAgent: vi.fn(async () => {}) };

    const title = await suggestChatTitle({ host, paseo: paseo as never, daemon, agentId: "chat-unlabeled" });

    expect(title).toBe("Q3 launch plan");
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0].config.provider).toBe("claude/haiku");
    expect(daemon.deleteAgent).toHaveBeenCalledWith(create.mock.calls[0]![0].agentId);
  });

  it("refuses a helper agent in a bot's dedicated workspace", async () => {
    const { paseo, create } = fakePaseo({
      agent: { id: "helper-1", cwd: "/data/Bots/bot-1", workspaceId: "wks-1", labels: { "paseo-bots.helper": "auto-rename" } },
      workspaces: {
        "wks-1": { id: "wks-1", background: true, projectRootPath: "/data/Bots", workspaceDirectory: "/data/Bots/bot-1", title: "Inbox" },
      },
    });
    const host = fakeHost([makeBot({ id: "bot-1", name: "Inbox", provider: "claude", model: null })]);

    await expect(suggestChatTitle({ host, paseo: paseo as never, daemon: { deleteAgent: vi.fn(async () => {}) }, agentId: "helper-1" })).rejects.toThrow(/bot chats/);
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses suggest-title RPC for non-bot agents without creating an agent", async () => {
    const { paseo, create } = fakePaseo({ agent: { id: "other", cwd: "/tmp", labels: {} } });
    const host = fakeHost([makeBot()]);
    const daemon = { rename: vi.fn(async () => {}), clearAttention: vi.fn(async () => {}), deleteAgent: vi.fn(async () => {}), configureAgent: vi.fn(async () => {}) };
    const handlers = new Map<string, (input: never, context: never) => unknown>();
    new ChatControls(host, daemon, null).register({
      handle: ((contract: { name: string }, handler: (input: never, context: never) => unknown) => handlers.set(contract.name, handler)) as never,
    });

    await expect(handlers.get("bots.chat.suggest-title")!({ agentId: "other" } as never, { paseo } as never)).rejects.toThrow(/bot chats/);
    expect(create).not.toHaveBeenCalled();
  });

  it("uses a one-time override instead of persisted Auto-rename settings when provided", async () => {
    const { paseo, create } = fakePaseo();
    const host = fakeHost([makeBot({ provider: "claude", model: null })]);
    const daemon = { deleteAgent: vi.fn(async () => {}) };

    const title = await suggestChatTitle({
      host,
      paseo: paseo as never,
      daemon,
      agentId: "chat-1",
      override: { ...DEFAULT_AUTO_RENAME, engine: "paseo", provider: "codex", model: "gpt-5.1-codex-mini" },
    });

    expect(title).toBe("Q3 launch plan");
    expect(create.mock.calls[0]![0].config.provider).toBe("codex/gpt-5.1-codex-mini");
    expect(daemon.deleteAgent).toHaveBeenCalledWith(create.mock.calls[0]![0].agentId);
  });

  it("formats the active Auto-rename model label across Paseo, bot fallback, and CLI modes", () => {
    const providers = [
      {
        provider: "claude",
        label: "Claude",
        models: [
          { id: "sonnet", label: "Claude Sonnet 4.6", isDefault: true },
          { id: "haiku", label: "Haiku 4.5" },
        ],
      },
    ];
    const opts = { defaultLabel: "Default", botModelLabel: "Bot's model", formatBotModel: (m: string) => `${m} (bot)` };

    expect(autoRenameModelLabel({ ...DEFAULT_AUTO_RENAME, provider: "claude", model: "haiku" }, providers, opts)).toBe("Claude · Haiku 4.5");
    expect(autoRenameModelLabel({ ...DEFAULT_AUTO_RENAME, provider: "claude", model: null }, providers, opts)).toBe("Claude Sonnet 4.6");
    expect(autoRenameModelLabel(DEFAULT_AUTO_RENAME, providers, { ...opts, bot: { provider: "claude", model: null } })).toBe("Claude Sonnet 4.6 (bot)");
    expect(autoRenameModelLabel(DEFAULT_AUTO_RENAME, providers, opts)).toBe("Bot's model");
    expect(autoRenameModelLabel({ ...DEFAULT_AUTO_RENAME, engine: "cli", cli: "claude", cliModel: "haiku" }, providers, opts)).toBe("Claude CLI · haiku");
    expect(autoRenameModelLabel({ ...DEFAULT_AUTO_RENAME, engine: "cli", cli: "codex", cliModel: "" }, providers, opts)).toBe("Codex CLI · Default");
  });
});
