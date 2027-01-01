import { getPaseoClient, usePaseo, useHosts } from "@getpaseo/plugin/client";
import type { PaseoAgent, PaseoApi } from "./paseo";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { BOT_LABEL } from "../shared/bot";
import { HELPER_LABEL, isBotWorkspace, isNotBotChat, PARENT_AGENT_LABEL, type BotWorkspaceCandidate, type BotWorkspaceIdentity } from "../shared/chat";
import { REPORT_TO_CHAT_LABEL } from "../shared/handoff";
import { botWorkspaceIdentity, listAllWorkspaces } from "../shared/listing";
import { paseoToolsState, type PaseoToolsConfig } from "../shared/paseo-tools";
import { expandProviderSnapshotEntries } from "../shared/provider-snapshot";
import type { ProviderOptionControl } from "./chat/composer/controls-logic";
import { chatBucket, orderChats } from "../shared/sidebar";
import { listedChat, listBotChats, listChatSubagents, sortSubagents, type BotChat } from "./chat-directory";
import { isChatArchiving } from "./chat-archive";
import { observeChatActivity } from "./chat-activity";
import { tr } from "./i18n";
import { surfaceStrings } from "./i18n/surface";

export interface LocalHost {
  id: string;
  label: string;
}

export interface BotHost {
  api: PaseoApi | null;
  /** Stable key for queries; the local host uses its own id. */
  key: string;
  label: string;
  isLocal: boolean;
  online: boolean;
}

type HostSummaries = ReturnType<typeof useHosts>;

function resolveHost(hostId: string | null, local: LocalHost, localApi: PaseoApi, hosts: HostSummaries): BotHost {
  if (!hostId || hostId === local.id) {
    return { api: localApi, key: local.id, label: local.label, isLocal: true, online: true };
  }
  const summary = hosts.find((host) => host.serverId === hostId);
  const label = summary?.label ?? tr(surfaceStrings, "ui.unknownHost");
  if (summary?.status !== "online") return { api: null, key: hostId, label, isLocal: false, online: false };
  try {
    return { api: getPaseoClient(hostId), key: hostId, label, isLocal: false, online: true };
  } catch {
    return { api: null, key: hostId, label, isLocal: false, online: false };
  }
}

/** Resolves the host a bot runs on. `hostId === null` is the host that stores the bots. */
export function useBotHost(hostId: string | null, local: LocalHost): BotHost {
  const localApi = usePaseo();
  const hosts = useHosts();
  const summary = hostId ? hosts.find((host) => host.serverId === hostId) : undefined;
  const status = summary?.status;
  return useMemo(
    () => resolveHost(hostId, local, localApi, hosts),
    // Only the fields that change the result.
    [hostId, local.id, local.label, localApi, summary?.label, status],
  );
}

/** The same resolution outside render, e.g. for menu actions. */
export function useHostResolver(local: LocalHost): (hostId: string | null) => BotHost {
  const localApi = usePaseo();
  const hosts = useHosts();
  return (hostId) => resolveHost(hostId, local, localApi, hosts);
}

export function useProviders(host: BotHost) {
  return useQuery({
    queryKey: ["paseo-bots", "providers", host.key],
    enabled: !!host.api,
    staleTime: 60_000,
    queryFn: async () => {
      const snapshot = await host.api!.providers.snapshot();
      return expandProviderSnapshotEntries(snapshot).filter((entry) => entry.enabled);
    },
  });
}

/**
 * The provider's own option controls (Claude's Fast mode, Codex's service tier) for a
 * model, as the composer reads them. Null when the host can't list them.
 */
export function useProviderControls(host: BotHost, provider: string, model: string | null, cwd: string, enabled = true) {
  return useQuery({
    queryKey: ["paseo-bots", "provider-controls", host.key, provider, model, cwd],
    enabled: enabled && Boolean(host.api && provider),
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<{ controls: ProviderOptionControl[]; options: Record<string, unknown> } | null> => {
      if (typeof host.api?.providers?.listControls !== "function") return null;
      try {
        const res = await host.api.providers.listControls({ provider: model ? `${provider}/${model}` : provider, cwd });
        return { controls: (res.controls ?? []) as ProviderOptionControl[], options: res.options ?? {} };
      } catch {
        return null;
      }
    },
  });
}

export function useAgentProfiles(host: BotHost) {
  return useQuery({
    queryKey: ["paseo-bots", "profiles", host.key],
    enabled: !!host.api,
    staleTime: 60_000,
    queryFn: async () => (await host.api!.config.get()).config.agentProfiles ?? [],
  });
}

export function useHostWorkspaces(host: BotHost) {
  return useQuery({
    queryKey: ["paseo-bots", "workspaces", host.key],
    enabled: !!host.api,
    staleTime: 30_000,
    queryFn: async () => {
      const result = await host.api!.workspaces.list();
      return result.entries.map((workspace) => ({
        id: workspace.id,
        label: workspace.title || `${workspace.projectDisplayName} · ${workspace.name}`,
        directory: workspace.workspaceDirectory ?? workspace.projectRootPath,
      }));
    },
  });
}

export function useBotChats(host: BotHost, bot: string | BotWorkspaceIdentity, enabled = true) {
  const queryClient = useQueryClient();
  const botId = typeof bot === "string" ? bot : bot.id;
  const identity = botWorkspaceIdentity(bot);
  return useQuery({
    queryKey: ["paseo-bots", "chats", host.key, botId],
    meta: { bot: identity },
    enabled: enabled && !!host.api,
    // The local host also pushes agent updates (useChatInvalidation), but a host can stop
    // delivering them (#35), so every host is polled as a fallback.
    refetchInterval: enabled ? 30_000 : false,
    queryFn: ({ signal }): Promise<BotChat[]> => {
      const workspaceIds =
        typeof host.api!.workspaces?.list === "function"
          ? queryClient
              .fetchQuery({
                queryKey: ["paseo-bots", "all-workspaces", host.key],
                staleTime: 15_000,
                queryFn: ({ signal: querySignal }) => listAllWorkspaces(host.api!, querySignal),
              })
              .then(
                (workspaces) => workspaces.filter((workspace) => isBotWorkspace(workspace, identity)).map((workspace) => workspace.id),
                (error) => {
                  if (signal?.aborted) throw error;
                  return undefined;
                },
              )
          : undefined;
      return listBotChats(host.api!, botId, signal, host.key, { bot: identity, ...(workspaceIds ? { workspaceIds } : {}) });
    },
  });
}

/** Child subagents spawned by a bot chat, including background ones hidden from Paseo's lists. */
export function useChatSubagents(host: BotHost, chatId: string | null, enabled = true) {
  return useQuery<PaseoAgent[]>({
    queryKey: ["paseo-bots", "subagents", host.key, chatId],
    enabled: enabled && !!host.api && !!chatId,
    refetchInterval: enabled
      ? (query) => {
          const active = query.state.data?.some((agent) => {
            const bucket = chatBucket(agent);
            return bucket === "running" || bucket === "waiting" || bucket === "needs_input";
          });
          return active ? 5_000 : 15_000;
        }
      : false,
    queryFn: ({ signal }) => listChatSubagents(host.api!, chatId!, signal),
  });
}

const INVALIDATION_THROTTLE_MS = 1_500;
const WORKSPACE_PROBE_TTL_MS = 60_000;
const WORKSPACE_PROBE_MAX_ENTRIES = 500;

interface SharedInvalidator {
  refs: number;
  dispose(): void;
}

/** One shared listener and invalidator per (paseo, queryClient) pair. */
const invalidators = new WeakMap<object, WeakMap<object, SharedInvalidator>>();

function sameRelevantAgentFields(current: PaseoAgent, next: PaseoAgent): boolean {
  return (
    current.status === next.status &&
    current.title === next.title &&
    current.updatedAt === next.updatedAt &&
    current.requiresAttention === next.requiresAttention &&
    current.attentionReason === next.attentionReason &&
    current.archivedAt === next.archivedAt &&
    (current.pendingPermissions?.length ?? 0) === (next.pendingPermissions?.length ?? 0) &&
    current.waitingOn === next.waitingOn
  );
}

function isKeyPrefix(parent: readonly unknown[], key: readonly unknown[]): boolean {
  return parent.length < key.length && parent.every((value, index) => value === key[index]);
}

function createInvalidator(paseo: PaseoApi, queryClient: QueryClient, remove: () => void): SharedInvalidator {
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let subscription: { release(): Promise<void> } | null = null;
  const pending = new Map<string, readonly unknown[]>();
  const probedWorkspaces = new Map<string, number>();
  const workspaceProbes = new Map<string, { requested: Set<string>; queued: Set<string> }>();
  const abort = new AbortController();
  const flush = () => {
    timer = null;
    if (closed) return;
    const all = [...pending.values()];
    pending.clear();
    const keys = all.filter((key) => !all.some((other) => other !== key && isKeyPrefix(other, key)));
    for (const key of keys) void queryClient.invalidateQueries({ queryKey: key });
  };
  const queue = (key: readonly unknown[]) => {
    if (closed) return;
    pending.set(JSON.stringify(key), key);
    if (timer === null) timer = setTimeout(flush, INVALIDATION_THROTTLE_MS);
  };
  const patchBotChat = (serverId: string, botId: string, agent: PaseoAgent, activityAt: string) => {
    const key = ["paseo-bots", "chats", serverId, botId] as const;
    const existing = queryClient.getQueryData<BotChat[]>(key);
    if (!existing) {
      queue(key);
      return;
    }
    const idx = existing.findIndex((chat) => chat.id === agent.id);
    const patched = listedChat(agent, activityAt);
    if (!patched || agent.archivedAt || isChatArchiving(serverId, agent.id)) {
      if (idx >= 0) {
        queryClient.setQueryData<BotChat[]>(key, (current) => (current ? current.filter((chat) => chat.id !== agent.id) : current));
      }
      return;
    }
    if (idx >= 0) {
      const current = existing[idx]!;
      if (current.activityAt === patched.activityAt && sameRelevantAgentFields(current, patched)) return;
      queryClient.setQueryData<BotChat[]>(key, orderChats(existing.map((chat, index) => (index === idx ? patched : chat)), "activity"));
      return;
    }
    if (!agent.internal && !isNotBotChat(agent.labels)) queue(key);
  };
  const patchSubagent = (serverId: string, parentId: string, agent: PaseoAgent) => {
    const key = ["paseo-bots", "subagents", serverId, parentId] as const;
    const existing = queryClient.getQueryData<PaseoAgent[]>(key);
    if (!existing) {
      queue(key);
      return;
    }
    const idx = existing.findIndex((subagent) => subagent.id === agent.id);
    if (agent.archivedAt) {
      if (idx >= 0) {
        queryClient.setQueryData<PaseoAgent[]>(key, (current) => (current ? current.filter((subagent) => subagent.id !== agent.id) : current));
      }
      return;
    }
    if (idx >= 0) {
      const current = existing[idx]!;
      if (sameRelevantAgentFields(current, agent)) return;
      queryClient.setQueryData<PaseoAgent[]>(key, sortSubagents(existing.map((subagent, index) => (index === idx ? agent : subagent))));
      return;
    }
    if (agent.id !== parentId && !agent.internal && !agent.labels?.[HELPER_LABEL]) queue(key);
  };
  const markWorkspaceProbed = (probeKey: string): boolean => {
    const now = Date.now();
    for (const [key, expiresAt] of probedWorkspaces) {
      if (expiresAt <= now) probedWorkspaces.delete(key);
    }
    const existing = probedWorkspaces.get(probeKey);
    if (existing !== undefined && existing > now) return false;
    while (probedWorkspaces.size >= WORKSPACE_PROBE_MAX_ENTRIES) {
      const oldest = probedWorkspaces.keys().next().value;
      if (oldest === undefined) break;
      probedWorkspaces.delete(oldest);
    }
    probedWorkspaces.set(probeKey, now + WORKSPACE_PROBE_TTL_MS);
    return true;
  };
  const runWorkspaceProbe = (
    serverId: string,
    state: { requested: Set<string>; queued: Set<string> },
  ) => {
    void listAllWorkspaces(paseo, abort.signal)
      .then((fresh) => {
        if (closed) return;
        queryClient.setQueryData(["paseo-bots", "all-workspaces", serverId], fresh);
        const byId = new Map<string, (typeof fresh)[number]>();
        for (const entry of fresh) {
          if (!byId.has(entry.id)) byId.set(entry.id, entry);
        }
        const chats = queryClient.getQueryCache().findAll({ queryKey: ["paseo-bots", "chats", serverId] });
        const classify = (ids: Iterable<string>) => {
          for (const id of ids) {
            const found = byId.get(id);
            if (!found) continue;
            for (const query of chats) {
              const botId = typeof query.queryKey[3] === "string" ? query.queryKey[3] : undefined;
              const metaBot = (query.meta as { bot?: BotWorkspaceIdentity } | undefined)?.bot;
              if (botId && metaBot && isBotWorkspace(found, metaBot)) {
                queue(["paseo-bots", "chats", serverId, botId]);
              }
            }
          }
        };
        classify(state.requested);
        classify(state.queued);
        const missing = [...state.queued].filter((id) => !byId.has(id));
        if (missing.length > 0) {
          state.requested = new Set(missing);
          state.queued = new Set();
          runWorkspaceProbe(serverId, state);
          return;
        }
        workspaceProbes.delete(serverId);
      })
      .catch(() => {
        if (!closed && workspaceProbes.get(serverId) === state) workspaceProbes.delete(serverId);
      });
  };
  const probeWorkspace = (serverId: string, workspaceId: string) => {
    if (typeof paseo.workspaces?.list !== "function") return;
    if (!markWorkspaceProbed(`${serverId}\0${workspaceId}`)) return;
    const active = workspaceProbes.get(serverId);
    if (active) {
      active.queued.add(workspaceId);
      return;
    }
    const state = { requested: new Set([workspaceId]), queued: new Set<string>() };
    workspaceProbes.set(serverId, state);
    runWorkspaceProbe(serverId, state);
  };
  const routeUnlabeledAgent = (serverId: string, agent: PaseoAgent, activityAt: string) => {
    if (isNotBotChat(agent.labels)) return;
    const workspaceId = agent.workspaceId;
    const workspaces = workspaceId
      ? queryClient.getQueryData<readonly (BotWorkspaceCandidate & { id: string })[]>(["paseo-bots", "all-workspaces", serverId])
      : undefined;
    const workspace = workspaceId ? workspaces?.find((entry) => entry.id === workspaceId) : undefined;
    let matched = false;
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ["paseo-bots", "chats", serverId] })) {
      const botId = typeof query.queryKey[3] === "string" ? query.queryKey[3] : undefined;
      if (!botId) continue;
      const data = query.state.data as readonly BotChat[] | undefined;
      const metaBot = (query.meta as { bot?: BotWorkspaceIdentity } | undefined)?.bot;
      if (data?.some((chat) => chat.id === agent.id) || (workspace && metaBot && isBotWorkspace(workspace, metaBot))) {
        matched = true;
        patchBotChat(serverId, botId, agent, activityAt);
      }
    }
    if (!matched && workspaceId && !workspace) probeWorkspace(serverId, workspaceId);
  };
  const unsubscribe = paseo.agents.subscribe((update) => {
    if (update.kind !== "upsert") {
      queue(["paseo-bots", "chats"]);
      queue(["paseo-bots", "subagents"]);
      return;
    }
    const agent = update.agent;
    const serverId = paseo.agents.ref(agent).address.serverId;
    const activityAt = observeChatActivity(serverId, agent);
    const botId = agent.labels?.[BOT_LABEL];
    const parentId = agent.labels?.[PARENT_AGENT_LABEL];
    const reportsTo = botId ? undefined : agent.labels?.[REPORT_TO_CHAT_LABEL];
    if (botId) patchBotChat(serverId, botId, agent, activityAt);
    if (parentId) patchSubagent(serverId, parentId, agent);
    if (reportsTo && reportsTo !== parentId) patchSubagent(serverId, reportsTo, agent);
    if (!botId && !parentId && !agent.internal) routeUnlabeledAgent(serverId, agent, activityAt);
  });
  // The daemon only sends agent updates to sessions that subscribed through a list request.
  void paseo.agents
    .list({ filter: { includeBackground: true }, page: { limit: 1 }, subscribe: {} })
    .then((result) => {
      if (closed) void result.subscription.release();
      else subscription = result.subscription;
    })
    .catch(() => {});
  return {
    refs: 0,
    dispose() {
      if (closed) return;
      closed = true;
      abort.abort();
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending.clear();
      probedWorkspaces.clear();
      workspaceProbes.clear();
      unsubscribe();
      void subscription?.release();
      remove();
    },
  };
}

function acquireInvalidator(paseo: PaseoApi, queryClient: QueryClient): () => void {
  let byClient = invalidators.get(paseo);
  if (!byClient) {
    byClient = new WeakMap();
    invalidators.set(paseo, byClient);
  }
  const map = byClient;
  let shared = map.get(queryClient as object);
  if (!shared) {
    shared = createInvalidator(paseo, queryClient, () => map.delete(queryClient as object));
    map.set(queryClient as object, shared);
  }
  const entry = shared;
  entry.refs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.refs -= 1;
    if (entry.refs <= 0) entry.dispose();
  };
}

/** Refetches chat lists shortly after relevant agent updates, so chats routines start show up too. */
export function useChatInvalidation(enabled = true) {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    return acquireInvalidator(paseo, queryClient);
  }, [paseo, queryClient, enabled]);
}

/** The host's Paseo-tools settings for a provider, and a way to turn them on. */
export function usePaseoTools(host: BotHost, provider: string) {
  const queryClient = useQueryClient();
  const key = ["paseo-bots", "paseo-tools", host.key];
  const config = useQuery({
    queryKey: key,
    enabled: !!host.api,
    staleTime: 30_000,
    queryFn: async () => (await host.api!.config.get()).config as PaseoToolsConfig,
  });
  const state = config.data ? paseoToolsState(config.data, provider) : null;
  const turnOn = async () => {
    if (!host.api || !state || state.on) return;
    await host.api.config.patch(state.reason === "provider" ? { providers: { [provider]: { paseoTools: { enabled: true } } } } : { mcp: { injectIntoAgents: true } });
    await queryClient.invalidateQueries({ queryKey: key });
  };
  return { state, loading: config.isLoading, turnOn };
}
