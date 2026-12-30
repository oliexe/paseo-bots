import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { BOT_LABEL, type Bot } from "../shared/bot";
import { HELPER_LABEL, isBotWorkspace, PARENT_AGENT_LABEL } from "../shared/chat";
import {
  DELEGATION_REPORT_CUE_RE,
  extractAgentMessageSender,
  type DashboardLampKind,
} from "../shared/dashboard";
import { ASKED_IN_LABEL, ASK_NOTIFY_LABEL, REPORT_TO_CHAT_LABEL } from "../shared/handoff";
import { botWorkspaceIdentity, listAllWorkspaces, mergeAgent } from "../shared/listing";
import type { LocalHost } from "./data";
import type { PaseoAgent, PaseoApi } from "./paseo";

export interface DelegatedSubChat {
  chat: PaseoAgent;
  parentChatId: string;
  botId: string | null;
  botName: string;
  hostId: string;
  statusKind: DashboardLampKind;
  initializing: boolean;
}

type AgentListFilter = NonNullable<NonNullable<Parameters<PaseoApi["agents"]["list"]>[0]>["filter"]>;

function isArchivedAgent(agent: PaseoAgent): boolean {
  const extra = agent as PaseoAgent & { archived?: boolean };
  return Boolean(agent.archivedAt) || extra.archived === true;
}

async function collectAgents(
  api: PaseoApi,
  filter: AgentListFilter,
  signal: AbortSignal | undefined,
  agents: Map<string, PaseoAgent>,
  accept?: (agent: PaseoAgent) => boolean,
): Promise<void> {
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    if (signal?.aborted) throw Object.assign(new Error("Canceled"), { name: "AbortError" });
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
    if (result.pageInfo?.hasMore && (!cursor || cursors.has(cursor))) break;
    if (cursor) cursors.add(cursor);
  } while (cursor);
}

function classifySubChatStatus(agent: PaseoAgent): { kind: DashboardLampKind; initializing: boolean; priority: number } {
  if ((agent.pendingPermissions?.length ?? 0) > 0 || agent.attentionReason === "permission") {
    return { kind: "permission", initializing: false, priority: 0 };
  }
  if (agent.status === "error" || agent.attentionReason === "error") {
    return { kind: "error", initializing: false, priority: 1 };
  }
  if (agent.status === "running" || agent.status === "initializing") {
    return { kind: "running", initializing: agent.status === "initializing", priority: 2 };
  }
  if (agent.status === "closed") {
    return { kind: "closed", initializing: false, priority: 4 };
  }
  return { kind: "idle", initializing: false, priority: 3 };
}

async function earliestTimelineEntries(api: PaseoApi, agentId: string) {
  const handle = api.agents.ref(agentId);
  let page = await handle.timeline.refetch({ direction: "tail", projection: "projected", limit: 80 });
  if (page.error) return [];
  let earliest = page.entries;
  for (let hops = 0; hops < 2 && page.hasOlder && page.startCursor; hops++) {
    const prev = await handle.timeline.refetch({
      direction: "before",
      cursor: page.startCursor,
      projection: "projected",
      limit: 80,
    });
    if (prev.error || prev.entries.length === 0) break;
    page = prev;
    earliest = prev.entries;
  }
  return earliest;
}

async function detectDelegationParent(
  api: PaseoApi,
  agent: PaseoAgent,
  activeIds: ReadonlySet<string>,
): Promise<string | null> {
  const labels = agent.labels ?? {};

  // 1. Explicit subagent parent
  const parentId = labels[PARENT_AGENT_LABEL]?.trim();
  if (parentId && parentId !== agent.id && activeIds.has(parentId)) {
    return parentId;
  }

  // 2. Explicit report-to-chat label (survives `paseo agent detach`)
  const reportToChat = labels[REPORT_TO_CHAT_LABEL]?.trim();
  if (reportToChat && reportToChat !== agent.id && activeIds.has(reportToChat)) {
    return reportToChat;
  }

  // 3. Explicit paseo-bots handoff label with callback notify enabled
  const askedIn = labels[ASKED_IN_LABEL]?.trim();
  if (askedIn && askedIn !== agent.id && activeIds.has(askedIn) && labels[ASK_NOTIFY_LABEL] === "true") {
    return askedIn;
  }

  // 4. Deterministic initiating agent_message requiring verification/report-back
  try {
    const entries = await earliestTimelineEntries(api, agent.id);
    let inspected = 0;
    for (const entry of entries) {
      const msg = extractAgentMessageSender(entry.item);
      if (!msg) continue;
      inspected += 1;
      if (msg.senderId !== agent.id && activeIds.has(msg.senderId)) {
        if (askedIn === msg.senderId || DELEGATION_REPORT_CUE_RE.test(msg.text)) {
          return msg.senderId;
        }
      }
      if (inspected >= 3) break;
    }
  } catch {
    // Ignore transient timeline errors on individual agents.
  }
  return null;
}

/**
 * Discovers active delegated sub-chats (2nd/3rd-level chats that report back to a parent chat)
 * and returns a live Map keyed by parent chat ID. Archived chats, workspaces, and bots are excluded.
 */
export function useDelegatedSubChats(
  localHost: LocalHost,
  bots: readonly Bot[],
  fallbackBotName: string,
): ReadonlyMap<string, DelegatedSubChat[]> {
  const localApi = usePaseo();

  // Shares the ["paseo-bots", "chats"] prefix so useChatInvalidation keeps statuses live.
  const liveAgentsQuery = useQuery({
    queryKey: ["paseo-bots", "chats", "dashboard-delegation-agents", localHost.id],
    enabled: bots.length > 0,
    refetchInterval: 15_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      const agents = new Map<string, PaseoAgent>();
      await collectAgents(
        localApi,
        { includeBackground: true, includeArchived: false },
        signal,
        agents,
        (agent) => !isArchivedAgent(agent) && !agent.internal && !agent.labels?.[HELPER_LABEL],
      );
      return [...agents.values()].filter((agent) => !isArchivedAgent(agent));
    },
  });

  const workspacesQuery = useQuery({
    queryKey: ["paseo-bots", "all-workspaces", localHost.id],
    enabled: bots.length > 0 && typeof localApi.workspaces?.list === "function",
    staleTime: 15_000,
    queryFn: ({ signal }) => listAllWorkspaces(localApi, signal),
  });

  const activeAgents = liveAgentsQuery.data ?? [];
  const activeIdsKey = useMemo(
    () =>
      activeAgents
        .map(
          (a) =>
            `${a.id}:${a.labels?.[PARENT_AGENT_LABEL] ?? ""}:${a.labels?.[REPORT_TO_CHAT_LABEL] ?? ""}:${a.labels?.[ASKED_IN_LABEL] ?? ""}:${a.labels?.[ASK_NOTIFY_LABEL] ?? ""}`,
        )
        .sort()
        .join("|"),
    [activeAgents],
  );

  const linksQuery = useQuery({
    queryKey: ["paseo-bots", "dashboard-delegation-links", localHost.id, activeIdsKey],
    enabled: activeAgents.length > 1,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const activeIds = new Set(activeAgents.map((a) => a.id));
      const links: Record<string, string> = {};
      const concurrency = 4;
      let cursor = 0;
      const worker = async () => {
        while (cursor < activeAgents.length) {
          if (signal?.aborted) return;
          const agent = activeAgents[cursor++]!;
          const parentId = await detectDelegationParent(localApi, agent, activeIds);
          if (parentId) links[agent.id] = parentId;
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, activeAgents.length) }, () => worker()));
      return links;
    },
  });

  return useMemo(() => {
    const result = new Map<string, DelegatedSubChat[]>();
    const links = linksQuery.data;
    if (!links || activeAgents.length === 0) return result;

    const botById = new Map(bots.map((b) => [b.id, b] as const));
    const archivedWorkspaceIds = new Set<string>();
    const workspaceBotMap = new Map<string, string>();
    for (const ws of workspacesQuery.data ?? []) {
      const wsExtra = ws as typeof ws & { archivedAt?: string | null; archived?: boolean };
      if (wsExtra.archivedAt || wsExtra.archived === true) {
        archivedWorkspaceIds.add(ws.id);
        continue;
      }
      const owner = bots.find((bot) => isBotWorkspace(ws, botWorkspaceIdentity(bot)));
      if (owner) workspaceBotMap.set(ws.id, owner.id);
    }

    const resolveBot = (agent: PaseoAgent): Bot | null => {
      const labeled = agent.labels?.[BOT_LABEL];
      if (labeled && botById.has(labeled)) return botById.get(labeled)!;
      const byWs = agent.workspaceId ? workspaceBotMap.get(agent.workspaceId) : undefined;
      return byWs ? (botById.get(byWs) ?? null) : null;
    };

    const liveById = new Map<string, PaseoAgent>();
    for (const agent of activeAgents) {
      if (isArchivedAgent(agent)) continue;
      if (agent.workspaceId && archivedWorkspaceIds.has(agent.workspaceId)) continue;
      const labeledBotId = agent.labels?.[BOT_LABEL];
      if (labeledBotId && !botById.has(labeledBotId)) continue;
      liveById.set(agent.id, agent);
    }

    const grouped = new Map<string, { item: DelegatedSubChat; priority: number; updatedAt: number }[]>();
    for (const agent of liveById.values()) {
      const parentChatId = links[agent.id];
      if (!parentChatId || !liveById.has(parentChatId)) continue;
      const bot = resolveBot(agent);
      const status = classifySubChatStatus(agent);
      const entry: DelegatedSubChat = {
        chat: agent,
        parentChatId,
        botId: bot?.id ?? null,
        botName: bot?.name ?? fallbackBotName,
        hostId: localHost.id,
        statusKind: status.kind,
        initializing: status.initializing,
      };
      const list = grouped.get(parentChatId) ?? [];
      list.push({
        item: entry,
        priority: status.priority,
        updatedAt: Date.parse(agent.updatedAt || agent.createdAt) || 0,
      });
      grouped.set(parentChatId, list);
    }

    for (const [parentId, items] of grouped) {
      items.sort((a, b) => a.priority - b.priority || b.updatedAt - a.updatedAt);
      result.set(
        parentId,
        items.map((x) => x.item),
      );
    }
    return result;
  }, [activeAgents, bots, fallbackBotName, linksQuery.data, localHost.id, workspacesQuery.data]);
}
