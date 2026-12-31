import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { registerChatRpcs } from "../server/chats";
import { BOT_LABEL } from "../shared/bot";
import { chatCreateRpc } from "../shared/rpc";
import { newUuid } from "../shared/uuid";
import { fakeHost, makeBot } from "./helpers";

function fixture(extraBots: ReturnType<typeof makeBot>[] = []) {
  const bot = makeBot({
    model: "test", cwd: "/work", soul: "Check the totals",
    playbooks: [{ id: "tax", name: "Tax", triggers: ["invoice"], instructions: "Verify VAT" }],
  });
  const host = fakeHost([bot, makeBot({ id: "away", hostId: "remote" }), makeBot({ id: "old", archived: true }), ...extraBots]);
  const agents = new Map<string, { labels: Record<string, string>; workspaceId: string; archivedAt?: string }>();
  const create = vi.fn(async ({ agentId, labels }: { agentId: string; labels: Record<string, string> }) => {
    agents.set(agentId, { labels, workspaceId: "workspace" });
    return { id: agentId };
  });
  const paseo = {
    agents: { ref: (id: string) => ({ refresh: async () => agents.has(id) ? { agent: agents.get(id) } : null }) },
    workspaces: { list: async () => ({ entries: [] }), create: async () => ({ agents: { create } }) },
  };
  const mountTools = vi.fn(async () => ({ type: "http", url: "http://localhost/tools" }));
  const handle = vi.fn();
  registerChatRpcs({ handle } as never, host, { mountTools } as never);
  const call = (name: string, input: object = {}) => {
    const [rpc, handler] = handle.mock.calls.find(([rpc]) => rpc.name === name)!;
    return handler(rpc.input.parse(input), { paseo });
  };
  return { call, create, agents, mountTools, botId: bot.id };
}

describe("same-host bot RPCs", () => {
  let home: string;
  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "paseo-bots-chat-"));
    vi.stubEnv("PASEO_HOME", home);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
  });

  it("lists only local active bot ids and names and rejects unavailable destinations", async () => {
    const { call, botId, create } = fixture();
    expect(await call("bots.list")).toEqual({ bots: [{ id: botId, name: "Inbox" }] });
    for (const id of ["away", "old", "unknown"]) await expect(call("bots.chat.create", { botId: id })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it("uses the first message for playbooks without starting a turn and coalesces retries", async () => {
    const { call, create, mountTools, botId } = fixture();
    const agentId = newUuid();
    const open = () => call("bots.chat.create", { botId, agentId, title: "Billing", firstMessage: "An invoice for review" });
    const result = { agentId, workspaceId: "workspace" };
    expect(await Promise.all([open(), open()])).toEqual([result, result]);
    expect(await open()).toEqual(result);
    expect(mountTools).toHaveBeenCalledWith(botId, agentId);
    expect(create).toHaveBeenCalledTimes(1);
    const request = create.mock.calls[0]![0];
    expect(request).toMatchObject({ agentId, title: "Billing", labels: { [BOT_LABEL]: botId }, config: { systemPrompt: expect.stringContaining("Verify VAT") } });
    expect(request).not.toHaveProperty("prompt");
  });

  it("rejects a different bot racing to claim the same id", async () => {
    const { call, create, botId } = fixture([makeBot({ id: "other", model: "test" })]);
    const agentId = newUuid();
    const results = await Promise.allSettled([botId, "other"].map((id) => call("bots.chat.create", { botId: id, agentId })));
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("rejects unrelated, unlabeled and archived agents", async () => {
    const { call, agents, create, botId } = fixture();
    const agentId = newUuid();
    for (const owner of ["other", undefined, botId]) {
      const labels: Record<string, string> = owner ? { [BOT_LABEL]: owner } : {};
      agents.set(agentId, { labels, workspaceId: "w", archivedAt: owner === botId ? "yesterday" : undefined });
      await expect(call("bots.chat.create", { botId, agentId })).rejects.toThrow();
    }
    expect(create).not.toHaveBeenCalled();
  });

  it("allows another attempt after a failed creation", async () => {
    const { call, botId, create } = fixture();
    const agentId = newUuid();
    create.mockRejectedValueOnce(new Error("Provider unavailable"));
    await expect(call("bots.chat.create", { botId, agentId })).rejects.toThrow("Provider unavailable");
    expect(await call("bots.chat.create", { botId, agentId })).toEqual({ agentId, workspaceId: "workspace" });
  });

  it("allocates a new id when omitted and rejects invalid ids", async () => {
    const { call, botId } = fixture();
    const first = await call("bots.chat.create", { botId });
    const second = await call("bots.chat.create", { botId });
    expect(second.agentId).not.toEqual(first.agentId);
    expect(chatCreateRpc.input.safeParse({ botId, agentId: "invalid" }).success).toBe(false);
  });
});
