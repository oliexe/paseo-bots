import type { BotWorkspaceIdentity } from "./chat";

export interface ListPageInfo {
  readonly hasMore?: boolean;
  readonly nextCursor?: string | null;
}

export interface WorkspaceListApi<Entry = unknown> {
  readonly workspaces?: {
    list(options?: {
      filter: { includeBackground: boolean };
      page?: { limit: number; cursor?: string };
    }): Promise<{ readonly entries: readonly Entry[]; readonly pageInfo?: ListPageInfo | null }>;
  };
}

export interface MergeableAgent {
  readonly id: string;
  readonly updatedAt: string;
  readonly archivedAt?: string | null;
}

/** Canonical query-meta identity shared by useBotChats and sidebar search observers. */
export function botWorkspaceIdentity(bot: string | BotWorkspaceIdentity): BotWorkspaceIdentity {
  return typeof bot === "string"
    ? { id: bot, name: "", cwd: null, chatWorkspace: "background" }
    : { id: bot.id, name: bot.name, cwd: bot.cwd, chatWorkspace: bot.chatWorkspace };
}

/** Follows every workspace page (including background ones), guarding against empty or repeated cursors. */
export async function listAllWorkspaces<Entry>(api: WorkspaceListApi<Entry>, signal?: AbortSignal): Promise<Entry[]> {
  if (typeof api.workspaces?.list !== "function") return [];
  const entries: Entry[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    if (signal?.aborted) throw Object.assign(new Error("Loading chats was canceled."), { name: "AbortError" });
    const result = await api.workspaces.list({
      filter: { includeBackground: true },
      ...(cursor ? { page: { limit: 200, cursor } } : {}),
    });
    entries.push(...result.entries);
    if (!result.pageInfo?.hasMore) return entries;
    const next = result.pageInfo.nextCursor;
    if (!next || cursors.has(next)) throw new Error("Paseo could not advance the workspace list.");
    cursors.add(next);
    cursor = next;
  }
}

function timestampValue(value: string | null | undefined): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Deterministic agent merge: newer updatedAt wins; ties favor archivedAt, then the first seen. */
export function mergeAgent<Agent extends MergeableAgent>(map: Map<string, Agent>, agent: Agent): void {
  const previous = map.get(agent.id);
  if (!previous) {
    map.set(agent.id, agent);
    return;
  }
  const nextAt = timestampValue(agent.updatedAt);
  const prevAt = timestampValue(previous.updatedAt);
  if (nextAt > prevAt || (nextAt === prevAt && !previous.archivedAt && Boolean(agent.archivedAt))) {
    map.set(agent.id, agent);
  }
}
