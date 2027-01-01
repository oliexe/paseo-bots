import { describe, expect, it, vi } from "vitest";
import { BOT_WORKSPACE_METADATA, isBotWorkspace, startBotChat, syncBotWorkspaceTitle, type ChatApi } from "../shared/chat";
import { EMPTY_LIBRARY } from "../shared/bot";
import { makeBot } from "./helpers";

function fixture(background: boolean) {
  const snapshot = { projectId: "project", projectRootPath: "/bots", workspaceDirectory: "/bots/inbox", title: "Inbox", background };
  const handle = {
    current: () => snapshot,
    refresh: async () => snapshot,
    setTitle: vi.fn(),
    archive: vi.fn(),
    agents: { create: vi.fn(async (_options: object) => ({ id: "chat" })) },
  };
  const api = {
    projects: { list: async () => ({ projects: [snapshot] }) },
    workspaces: { list: vi.fn(async () => ({ entries: [snapshot] })), ref: vi.fn(() => handle), open: vi.fn(async () => handle), create: vi.fn(async () => handle) },
    providers: { snapshot: async () => ({ entries: [] }) },
  } satisfies ChatApi;
  const start = () => startBotChat(api, { bot: makeBot({ model: "model" }), library: EMPTY_LIBRARY, placement: { path: "/bots/inbox", projectRoot: "/bots" }, prompt: "Hello", systemPrompt: "Help" });
  return { api, start, createAgent: handle.agents.create };
}

describe("bot chat placement", () => {
  it("returns the idle agent's id without passing a prompt to create", async () => {
    const { api, createAgent } = fixture(true);
    const id = await startBotChat(api, {
      bot: makeBot({ model: "model" }), library: EMPTY_LIBRARY,
      placement: { path: "/bots/inbox", projectRoot: "/bots" }, systemPrompt: "Help",
    });
    expect(id).toBe("chat");
    expect(createAgent.mock.calls[0]![0]).not.toHaveProperty("prompt");
  });

  it("creates background-workspace chats as native background agents", async () => {
    const { start, createAgent } = fixture(true);
    expect(await start()).toBe("chat");
    expect(createAgent).toHaveBeenCalledWith(expect.objectContaining({ background: true }));
  });

  it("creates a background workspace instead of reusing an older visible workspace", async () => {
    const { api, start } = fixture(false);
    expect(await start()).toBe("chat");
    expect(api.workspaces.create).toHaveBeenCalledWith({ title: "Inbox", background: true, source: { kind: "directory", path: "/bots/inbox", projectId: "project" } });
    expect(api.workspaces.ref).not.toHaveBeenCalled();
  });

  it("discovers and reuses the bot's background workspace", async () => {
    const { api, start } = fixture(true);
    await start();
    expect(api.workspaces.list).toHaveBeenCalledWith({ filter: { includeBackground: true } });
    expect(api.workspaces.ref).toHaveBeenCalled();
    expect(api.workspaces.create).not.toHaveBeenCalled();
  });
});

describe("visible chat workspaces", () => {
  function visibleFixture(existing: boolean | null) {
    const snapshot = { projectId: "project", projectRootPath: "/bots", workspaceDirectory: "/bots/inbox", title: "Inbox", background: existing ?? true };
    const handle = { current: () => snapshot, refresh: async () => snapshot, setTitle: vi.fn(), archive: vi.fn(), agents: { create: vi.fn(async (_options: object) => ({ id: "chat" })) } };
    const api = {
      projects: { list: async () => ({ projects: [snapshot] }) },
      workspaces: { list: vi.fn(async () => ({ entries: existing === null ? [] : [snapshot] })), ref: vi.fn(() => handle), open: vi.fn(async () => handle), create: vi.fn(async () => handle) },
      providers: { snapshot: async () => ({ entries: [] }) },
    } satisfies ChatApi;
    const start = () => startBotChat(api, { bot: makeBot({ model: "model", chatWorkspace: "visible" }), library: EMPTY_LIBRARY, placement: { path: "/bots/inbox", projectRoot: "/bots" }, prompt: "Hello", systemPrompt: "Help" });
    return { api, start, createAgent: handle.agents.create };
  }

  it("creates a normal workspace when the bot's chats are visible", async () => {
    const { api, start } = visibleFixture(true);
    await start();
    expect(api.workspaces.create).toHaveBeenCalledWith({ title: "Inbox", background: false, source: { kind: "directory", path: "/bots/inbox", projectId: "project" } });
  });

  it("reuses the bot's visible workspace", async () => {
    const { api, start } = visibleFixture(false);
    await start();
    expect(api.workspaces.ref).toHaveBeenCalled();
    expect(api.workspaces.create).not.toHaveBeenCalled();
  });

  it("leaves visible-workspace chats as normal foreground agents", async () => {
    const { start, createAgent } = visibleFixture(false);
    await start();
    expect(createAgent.mock.calls[0]![0]).not.toHaveProperty("background");
  });
});


type FixtureWorkspace = {
  id: string;
  projectId: string;
  projectRootPath: string;
  workspaceDirectory?: string;
  title: string | null;
  background?: boolean;
  metadata?: Record<string, unknown> | null;
  archivingAt?: string | null;
};

describe("renamed bot workspaces", () => {
  function makeHandle(entry: FixtureWorkspace) {
    return {
      current: () => entry,
      refresh: async () => entry,
      setTitle: vi.fn(async (title: string) => {
        entry.title = title;
      }),
      setMetadata: vi.fn(async (patch: Record<string, unknown>) => {
        entry.metadata = { ...(entry.metadata ?? {}), ...patch };
      }),
      archive: vi.fn(async () => undefined),
      agents: { create: vi.fn(async (_options: object) => ({ id: "chat" })) },
    };
  }

  function customFolderFixture(entries: FixtureWorkspace[]) {
    const handles = new Map<string, ReturnType<typeof makeHandle>>();
    for (const entry of entries) handles.set(entry.id, makeHandle(entry));
    const api = {
      projects: { list: async () => ({ projects: entries }) },
      workspaces: {
        list: vi.fn(async () => ({ entries })),
        ref: vi.fn((workspace: string | { id?: string; projectId?: string; projectRootPath?: string }) => handles.get(typeof workspace === "string" ? workspace : String(workspace.id))!),
        open: vi.fn(),
        create: vi.fn(),
      },
      providers: { snapshot: async () => ({ entries: [] }) },
    } satisfies ChatApi;
    return { api, handles };
  }

  function customStart(api: ChatApi, workspaceId?: string) {
    return startBotChat(api, {
      bot: makeBot({ id: "bot-chief", name: "Chief", cwd: "/work", model: "model" }),
      library: EMPTY_LIBRARY,
      placement: { path: "/work", projectRoot: null },
      ...(workspaceId ? { workspaceId } : {}),
      prompt: "Hello",
      systemPrompt: "Help",
    });
  }

  it("tags a custom-folder workspace found by the legacy title, then keeps it after the user renames it", async () => {
    const legacy = { id: "wks-chief", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "Chief", background: true, metadata: null as Record<string, unknown> | null };
    const { api, handles } = customFolderFixture([legacy]);
    const handle = handles.get("wks-chief")!;

    expect(await customStart(api)).toBe("chat");
    expect(handle.setMetadata).toHaveBeenCalledWith({ [BOT_WORKSPACE_METADATA]: "bot-chief" });
    expect(legacy.metadata).toEqual({ [BOT_WORKSPACE_METADATA]: "bot-chief" });

    legacy.title = "총괄";
    expect(await customStart(api)).toBe("chat");

    expect(api.workspaces.ref).toHaveBeenLastCalledWith(legacy);
    expect(api.workspaces.create).not.toHaveBeenCalled();
    expect(handle.setTitle).not.toHaveBeenCalled();
    expect(legacy.title).toBe("총괄");
  });

  it("never claims an untagged workspace in a shared custom folder that isn't named after the bot", async () => {
    // Another bot's legacy workspace, or the user's own workspace for the folder.
    const someoneElse = { id: "wks-other", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "Other", background: true, metadata: null };
    const { api, handles } = customFolderFixture([someoneElse]);
    const created = { id: "wks-new", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "Chief", background: true, metadata: null };
    const createdHandle = { current: () => created, refresh: async () => created, setTitle: vi.fn(async (_title: string) => {}), setMetadata: vi.fn(async (_patch: Record<string, unknown>) => {}), archive: vi.fn(async () => {}), agents: { create: vi.fn(async (_options: object) => ({ id: "chat" })) } };
    api.workspaces.create.mockResolvedValue(createdHandle as never);

    expect(await customStart(api)).toBe("chat");

    expect(api.workspaces.ref).not.toHaveBeenCalledWith(someoneElse);
    expect(handles.get("wks-other")!.setMetadata).not.toHaveBeenCalled();
    expect(api.workspaces.create).toHaveBeenCalledOnce();
    expect(createdHandle.setMetadata).toHaveBeenCalledWith({ [BOT_WORKSPACE_METADATA]: "bot-chief" });
  });

  it("ignores a /clear pin that no longer fits the bot's folder or belongs to another bot", async () => {
    const elsewhere = { id: "wks-elsewhere", projectId: "project", projectRootPath: "/old", workspaceDirectory: "/old", title: "Chief", background: true, metadata: null };
    const foreign = { id: "wks-foreign", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "Other", background: true, metadata: { [BOT_WORKSPACE_METADATA]: "bot-other" } };
    const mine = { id: "wks-chief", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "Chief", background: true, metadata: { [BOT_WORKSPACE_METADATA]: "bot-chief" } };
    const { api, handles } = customFolderFixture([elsewhere, foreign, mine]);

    expect(await customStart(api, "wks-elsewhere")).toBe("chat");
    expect(await customStart(api, "wks-foreign")).toBe("chat");

    expect(handles.get("wks-elsewhere")!.agents.create).not.toHaveBeenCalled();
    expect(handles.get("wks-foreign")!.agents.create).not.toHaveBeenCalled();
    expect(handles.get("wks-foreign")!.setMetadata).not.toHaveBeenCalled();
    expect(handles.get("wks-chief")!.agents.create).toHaveBeenCalledTimes(2);
  });

  it("prefers a workspace tagged for the bot over other workspaces in a shared custom folder", async () => {
    const other = { id: "wks-other", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "Other", background: true, metadata: null };
    const tagged = { id: "wks-chief", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "총괄", background: true, metadata: { [BOT_WORKSPACE_METADATA]: "bot-chief" } };
    const { api, handles } = customFolderFixture([other, tagged]);

    expect(await customStart(api)).toBe("chat");

    expect(api.workspaces.ref).toHaveBeenCalledWith(tagged);
    expect(api.workspaces.ref).not.toHaveBeenCalledWith(other);
    expect(handles.get("wks-chief")!.setMetadata).not.toHaveBeenCalled();
    expect(api.workspaces.create).not.toHaveBeenCalled();
  });

  it("keeps a renamed managed-folder workspace title instead of resetting it to the bot name", async () => {
    const renamed = { id: "wks-inbox", projectId: "project", projectRootPath: "/bots", workspaceDirectory: "/bots/inbox", title: "총괄", background: true };
    const setTitle = vi.fn();
    const handle = { current: () => renamed, refresh: async () => renamed, setTitle, archive: vi.fn(), agents: { create: vi.fn(async () => ({ id: "chat" })) } };
    const api = {
      projects: { list: async () => ({ projects: [renamed] }) },
      workspaces: { list: vi.fn(async () => ({ entries: [renamed] })), ref: vi.fn(() => handle), open: vi.fn(), create: vi.fn() },
      providers: { snapshot: async () => ({ entries: [] }) },
    } satisfies ChatApi;

    await startBotChat(api, { bot: makeBot({ model: "model" }), library: EMPTY_LIBRARY, placement: { path: "/bots/inbox", projectRoot: "/bots" }, prompt: "Hello", systemPrompt: "Help" });

    expect(setTitle).not.toHaveBeenCalled();
    expect(renamed.title).toBe("총괄");
  });

  it("creates the replacement chat in the workspace pinned by /clear without looking up another workspace", async () => {
    const pinned = { id: "wks-old", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "총괄", background: true, metadata: null };
    const { api, handles } = customFolderFixture([pinned]);
    const handle = handles.get("wks-old")!;

    expect(await customStart(api, "wks-old")).toBe("chat");

    expect(api.workspaces.ref).toHaveBeenCalledWith("wks-old");
    expect(api.workspaces.list).not.toHaveBeenCalled();
    expect(api.workspaces.create).not.toHaveBeenCalled();
    expect(handle.agents.create).toHaveBeenCalledOnce();
    expect(handle.agents.create).toHaveBeenCalledWith(expect.objectContaining({ background: true }));
    expect(handle.setMetadata).toHaveBeenCalledWith({ [BOT_WORKSPACE_METADATA]: "bot-chief" });
  });

  it("falls back to the bot workspace when the pinned workspace is gone", async () => {
    const fallback = { id: "wks-new", projectId: "project", projectRootPath: "/work", workspaceDirectory: "/work", title: "Chief", background: true, metadata: null };
    const missing = { current: () => null, refresh: async () => null, setTitle: vi.fn(async (_title: string) => {}), setMetadata: vi.fn(async (_patch: Record<string, unknown>) => {}), archive: vi.fn(async () => {}), agents: { create: vi.fn(async (_options: object) => ({ id: "chat" })) } };
    const fallbackHandle = { current: () => fallback, refresh: async () => fallback, setTitle: vi.fn(async (_title: string) => {}), setMetadata: vi.fn(async (_patch: Record<string, unknown>) => {}), archive: vi.fn(async () => {}), agents: { create: vi.fn(async (_options: object) => ({ id: "chat" })) } };
    const api = {
      projects: { list: async () => ({ projects: [fallback] }) },
      workspaces: {
        list: vi.fn(async () => ({ entries: [fallback] })),
        ref: vi.fn((workspace: string | { id?: string; projectId?: string; projectRootPath?: string }) => (workspace === "wks-missing" ? missing : fallbackHandle)),
        open: vi.fn(),
        create: vi.fn(),
      },
      providers: { snapshot: async () => ({ entries: [] }) },
    } satisfies ChatApi;

    expect(await customStart(api, "wks-missing")).toBe("chat");

    expect(api.workspaces.ref).toHaveBeenCalledWith("wks-missing");
    expect(api.workspaces.ref).toHaveBeenCalledWith(fallback);
    expect(fallbackHandle.agents.create).toHaveBeenCalledOnce();
    expect(api.workspaces.create).not.toHaveBeenCalled();
  });

  it("recognises a custom-folder workspace by metadata after a rename", () => {
    const bot = { id: "bot-chief", name: "Chief", cwd: "/work", chatWorkspace: "background" as const };
    const base = { background: true, projectRootPath: "/work", workspaceDirectory: "/work" };
    expect(isBotWorkspace({ ...base, title: "총괄", metadata: { [BOT_WORKSPACE_METADATA]: "bot-chief" } }, bot)).toBe(true);
    expect(isBotWorkspace({ ...base, title: "Chief", metadata: null }, bot)).toBe(true);
    expect(isBotWorkspace({ ...base, title: "총괄", metadata: null }, bot)).toBe(false);
    expect(isBotWorkspace({ ...base, title: "Chief", metadata: { [BOT_WORKSPACE_METADATA]: "bot-other" } }, bot)).toBe(false);
  });

  it("renames only workspaces still carrying the previous bot name", async () => {
    const oldTitle: FixtureWorkspace = { id: "wks-old-title", projectId: "project", projectRootPath: "/bots", workspaceDirectory: "/bots/inbox", title: "Inbox", background: true };
    const customTitle: FixtureWorkspace = { id: "wks-custom", projectId: "project", projectRootPath: "/bots", workspaceDirectory: "/bots/inbox", title: "총괄", background: false };
    const { api, handles } = customFolderFixture([oldTitle, customTitle]);

    await syncBotWorkspaceTitle(api, makeBot({ name: "New Name" }), { path: "/bots/inbox", projectRoot: "/bots" }, "Inbox");

    expect(handles.get("wks-old-title")!.setTitle).toHaveBeenCalledWith("New Name");
    expect(handles.get("wks-custom")!.setTitle).not.toHaveBeenCalled();
  });
});
