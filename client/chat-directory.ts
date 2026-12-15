import { BOT_LABEL } from "../shared/bot";
import { isBotWorkspace, isSubagentLabels, type BotWorkspaceIdentity } from "../shared/chat";
import type { PaseoAgent, PaseoApi } from "./paseo";
import { observeChatActivity } from "./chat-activity";
import { orderChats } from "../shared/sidebar";

export type BotChat = PaseoAgent & { activityAt: string };

export interface ListBotChatsOptions {
  bot?: BotWorkspaceIdentity;
  /** Pre-resolved workspace IDs belonging to this bot so callers can share one workspaces.list query. */
  workspaceIds?: readonly string[];
}

type AgentListFilter = NonNullable<NonNullable<Parameters<PaseoApi["agents"]["list"]>[0]>["filter"]>;

async function collectAgentPages(
  api: PaseoApi,
  filter: AgentListFilter,
  signal: AbortSignal | undefined,
  agents: Map<string, PaseoAgent>,
  accept?: (agent: PaseoAgent) => boolean,
): Promise<void> {
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    if (signal?.aborted) throw Object.assign(new Error("Loading chats was canceled."), { name: "AbortError" });
    const result: Awaited<ReturnType<PaseoApi["agents"]["list"]>> = await api.agents.list({
      filter,
      sort: [{ key: "updated_at", direction: "desc" }],
      page: { limit: 200, ...(cursor ? { cursor } : {}) },
      ...(signal ? { signal } : {}),
    });
    for (const { agent } of result.entries) {
      if (accept && !accept(agent)) continue;
      const previous = agents.get(agent.id);
      if (!previous || (Date.parse(agent.updatedAt) || 0) >= (Date.parse(previous.updatedAt) || 0)) agents.set(agent.id, agent);
    }
    cursor = result.pageInfo?.hasMore ? result.pageInfo.nextCursor : null;
    if (result.pageInfo?.hasMore && (!cursor || cursors.has(cursor))) throw new Error("Paseo could not load the next page of chats. Retry the chat list.");
    if (cursor) cursors.add(cursor);
  } while (cursor);
}

async function resolveBotWorkspaceIds(
  api: PaseoApi,
  botId: string,
  signal: AbortSignal | undefined,
  options?: ListBotChatsOptions,
): Promise<string[]> {
  if (options?.workspaceIds !== undefined) return [...new Set(options.workspaceIds)];
  if (typeof api.workspaces?.list !== "function") return [];
  if (signal?.aborted) throw Object.assign(new Error("Loading chats was canceled."), { name: "AbortError" });
  try {
    const result = await api.workspaces.list({ filter: { includeBackground: true } });
    const bot = options?.bot ?? { id: botId, name: "", cwd: null, chatWorkspace: "background" as const };
    return [...new Set(result.entries.filter((workspace) => isBotWorkspace(workspace, bot)).map((workspace) => workspace.id))];
  } catch (error) {
    if (signal?.aborted) {
      throw error instanceof Error && error.name === "AbortError"
        ? error
        : Object.assign(new Error("Loading chats was canceled."), { name: "AbortError" });
    }
    return [];
  }
}

/** Read every page: the host's default list window is not a bot's entire chat history. */
export async function listBotChats(
  api: PaseoApi,
  botId: string,
  signal?: AbortSignal,
  host = "local",
  options?: ListBotChatsOptions,
): Promise<BotChat[]> {
  const agents = new Map<string, PaseoAgent>();
  await collectAgentPages(api, { labels: { [BOT_LABEL]: botId }, includeBackground: true }, signal, agents);

  const workspaceIds = await resolveBotWorkspaceIds(api, botId, signal, options);
  for (const workspaceId of workspaceIds) {
    await collectAgentPages(
      api,
      { workspaceId, includeBackground: true, excludeSubagents: true },
      signal,
      agents,
      (agent) => {
        if (agent.internal || isSubagentLabels(agent.labels)) return false;
        const owner = agent.labels?.[BOT_LABEL];
        return !owner || owner === botId;
      },
    );
  }

  return orderChats([...agents.values()].filter((agent) => !agent.archivedAt)
    .map((agent) => ({ ...agent, activityAt: observeChatActivity(host, agent) })), "activity");
}
