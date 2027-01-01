import { BOT_LABEL } from "../shared/bot";
import { routineView } from "../shared/routine-delivery";
import { ROUTINE_LABEL, HELPER_LABEL, isBotWorkspace, isNotBotChat, PARENT_AGENT_LABEL, type BotWorkspaceIdentity } from "../shared/chat";
import { botWorkspaceIdentity, listAllWorkspaces, mergeAgent } from "../shared/listing";
import type { PaseoAgent, PaseoApi } from "./paseo";
import { isChatArchiving } from "./chat-archive";
import { observeChatActivity } from "./chat-activity";
import { REPORT_TO_CHAT_LABEL } from "../shared/handoff";
import { bucketRank, chatBucket, orderChats } from "../shared/sidebar";

export type BotChat = PaseoAgent & { activityAt: string };

/** Both paged lists and live updates go through here. The original agent stays addressable by id. */
export function listedChat(agent: PaseoAgent, activityAt: string): BotChat | null {
  const view = agent.labels?.[ROUTINE_LABEL] && routineView(agent);
  const chat = { ...agent, activityAt };
  if (!view) return chat;
  const bucket = chatBucket(agent);
  if (bucket === "needs_input" || bucket === "failed") return chat;
  if (view.state === "failed") return { ...chat, attentionReason: "error" };
  // An already active user turn may have a scheduled message queued behind it.
  if (agent.activeTurn?.startedAt && Date.parse(agent.activeTurn.startedAt) < Date.parse(view.startedAt)) return chat;
  if (view.activityAt === null) return null;
  return {
    ...chat, activityAt: view.activityAt, status: agent.status === "closed" ? "closed" : "idle", activeTurn: null, waitingOn: 0,
    requiresAttention: !!agent.requiresAttention && view.unread,
  };
}

export interface ListBotChatsOptions {
  bot?: BotWorkspaceIdentity;
  /** Pre-resolved workspace IDs belonging to this bot so callers can share one workspaces.list query. */
  workspaceIds?: readonly string[] | Promise<readonly string[] | undefined>;
}

const WORKSPACE_LIST_CONCURRENCY = 8;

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
      mergeAgent(agents, agent);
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
  if (options?.workspaceIds !== undefined) {
    const provided = await options.workspaceIds;
    if (provided !== undefined) return [...new Set(provided)];
  }
  if (typeof api.workspaces?.list !== "function") return [];
  if (signal?.aborted) throw Object.assign(new Error("Loading chats was canceled."), { name: "AbortError" });
  try {
    const entries = await listAllWorkspaces(api, signal);
    const bot = botWorkspaceIdentity(options?.bot ?? botId);
    return [...new Set(entries.filter((workspace) => isBotWorkspace(workspace, bot)).map((workspace) => workspace.id))];
  } catch (error) {
    if (signal?.aborted) {
      throw error instanceof Error && error.name === "AbortError"
        ? error
        : Object.assign(new Error("Loading chats was canceled."), { name: "AbortError" });
    }
    return [];
  }
}

async function collectBotWorkspaceChats(
  api: PaseoApi,
  botId: string,
  signal: AbortSignal | undefined,
  options?: ListBotChatsOptions,
): Promise<Map<string, PaseoAgent>[]> {
  const workspaceIds = await resolveBotWorkspaceIds(api, botId, signal, options);
  const maps = workspaceIds.map(() => new Map<string, PaseoAgent>());
  const accept = (agent: PaseoAgent) => {
    if (agent.internal || isNotBotChat(agent.labels)) return false;
    const owner = agent.labels?.[BOT_LABEL];
    return !owner || owner === botId;
  };
  for (let i = 0; i < workspaceIds.length; i += WORKSPACE_LIST_CONCURRENCY) {
    await Promise.all(
      workspaceIds
        .slice(i, i + WORKSPACE_LIST_CONCURRENCY)
        .map((workspaceId, offset) =>
          collectAgentPages(
            api,
            { workspaceId, includeBackground: true, excludeSubagents: true },
            signal,
            maps[i + offset]!,
            accept,
          ),
        ),
    );
  }
  return maps;
}

/** Read every page: the host's default list window is not a bot's entire chat history. */
export async function listBotChats(
  api: PaseoApi,
  botId: string,
  signal?: AbortSignal,
  host = "local",
  options?: ListBotChatsOptions,
): Promise<BotChat[]> {
  const labelAgents = new Map<string, PaseoAgent>();
  const [, workspaceMaps] = await Promise.all([
    collectAgentPages(api, { labels: { [BOT_LABEL]: botId }, includeBackground: true }, signal, labelAgents),
    collectBotWorkspaceChats(api, botId, signal, options),
  ]);
  const agents = new Map<string, PaseoAgent>();
  for (const agent of labelAgents.values()) mergeAgent(agents, agent);
  for (const map of workspaceMaps) {
    for (const agent of map.values()) mergeAgent(agents, agent);
  }

  return orderChats(
    [...agents.values()]
      .filter((agent) => !agent.archivedAt && !isChatArchiving(host, agent.id))
      .map((agent) => listedChat(agent, observeChatActivity(host, agent)))
      .filter((chat): chat is BotChat => chat !== null),
    "activity",
  );
}

function timestampValue(value: string | null | undefined): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Order delegated subagents by urgency first, then newest activity. */
export function sortSubagents(agents: readonly PaseoAgent[]): PaseoAgent[] {
  return [...agents].sort((a, b) => {
    const byBucket = bucketRank(chatBucket(a)) - bucketRank(chatBucket(b));
    if (byBucket !== 0) return byBucket;
    const byUpdated = timestampValue(b.updatedAt) - timestampValue(a.updatedAt);
    if (byUpdated !== 0) return byUpdated;
    const byCreated = timestampValue(b.createdAt) - timestampValue(a.createdAt);
    if (byCreated !== 0) return byCreated;
    return a.id.localeCompare(b.id);
  });
}

/** Child subagents spawned by a bot chat, including background ones hidden from Paseo's lists and delegated project agents that were detached. */
export async function listChatSubagents(
  api: PaseoApi,
  parentAgentId: string,
  signal?: AbortSignal,
): Promise<PaseoAgent[]> {
  const agents = new Map<string, PaseoAgent>();
  const accept = (agent: PaseoAgent) => agent.id !== parentAgentId && !agent.internal && !agent.labels?.[HELPER_LABEL];
  // Project agents the chat delegated to keep a Bots label after `paseo agent detach` drops the parent label.
  await Promise.all([
    collectAgentPages(api, { labels: { [PARENT_AGENT_LABEL]: parentAgentId }, includeBackground: true }, signal, agents, accept),
    collectAgentPages(api, { labels: { [REPORT_TO_CHAT_LABEL]: parentAgentId }, includeBackground: true }, signal, agents, (agent) => accept(agent) && !agent.labels?.[BOT_LABEL]),
  ]);
  return sortSubagents([...agents.values()].filter((agent) => !agent.archivedAt));
}
