// Pure sidebar logic, ported from Paseo so the bot list reads its chats the same
// way Paseo's sidebar reads workspaces (protocol/agent-state-bucket.ts,
// utils/sidebar-agent-state.ts, hooks/sidebar-workspaces-view-model.ts).

/** Paseo's sidebar status buckets, most urgent first. */
export type ChatBucket = "needs_input" | "failed" | "running" | "waiting" | "attention" | "done";

export interface ChatBucketInput {
  status: string;
  pendingPermissions?: readonly unknown[] | null;
  requiresAttention?: boolean | null;
  attentionReason?: string | null;
  waitingOn?: number | null;
  backgroundWork?: { count?: number | null; runningCount?: number | null } | null;
}

/**
 * Paseo's getAgentWaitingOn: the daemon's `waitingOn`, else running background work, else all of it.
 * A 0 is an answer, not a gap: `waitingOn: 0` means nothing is pending even if background work exists.
 */
export function agentWaitingOn(agent: Pick<ChatBucketInput, "waitingOn" | "backgroundWork"> | null | undefined): number {
  const count = agent?.waitingOn ?? agent?.backgroundWork?.runningCount ?? agent?.backgroundWork?.count ?? 0;
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

/** deriveAgentStateBucket: permission beats error beats running beats waiting; initializing is not running. */
export function chatBucket(agent: ChatBucketInput): ChatBucket {
  if ((agent.pendingPermissions?.length ?? 0) > 0 || agent.attentionReason === "permission") return "needs_input";
  if (agent.status === "error" || agent.attentionReason === "error") return "failed";
  if (agent.status === "running") return "running";
  if (agentWaitingOn(agent) > 0) return "waiting";
  if (agent.requiresAttention) return "attention";
  return "done";
}

/**
 * Collapsed-group priority (STATUS_BUCKET_PRIORITY): unlike the listing order,
 * active work (running / waiting) outranks attention so a busy bot keeps its ring.
 */
export const BUCKET_PRIORITY: readonly ChatBucket[] = ["needs_input", "failed", "running", "waiting", "attention", "done"];

export function bucketRank(bucket: ChatBucket): number {
  const rank = BUCKET_PRIORITY.indexOf(bucket);
  return rank === -1 ? BUCKET_PRIORITY.length : rank;
}

export function aggregateBuckets(buckets: Iterable<ChatBucket>): ChatBucket {
  let best = BUCKET_PRIORITY.length - 1;
  for (const bucket of buckets) {
    const rank = bucketRank(bucket);
    if (rank < best) best = rank;
  }
  return BUCKET_PRIORITY[best] ?? "done";
}

export const BUCKET_LABELS: Record<ChatBucket, string> = {
  needs_input: "Needs input",
  failed: "Failed",
  waiting: "Waiting",
  attention: "Ready to review",
  running: "Working",
  done: "Done",
};

/** Paseo's useLimitedSidebarGroup: groups longer than this get "Show more". */
export const SIDEBAR_GROUP_LIMIT = 20;

/**
 * Paseo's applyStoredOrdering: items keep their base order, except that the
 * items named in `storedOrder` fill their own slots in the stored order. New
 * items therefore appear where the base order puts them and never reshuffle
 * the ones the user arranged.
 */
export function applyStoredOrdering<T>(items: readonly T[], storedOrder: readonly string[], getKey: (item: T) => string): T[] {
  if (items.length <= 1 || storedOrder.length === 0) return [...items];
  const byKey = new Map<string, T>();
  for (const item of items) byKey.set(getKey(item), item);
  const pruned: string[] = [];
  const seen = new Set<string>();
  for (const key of storedOrder) {
    if (!byKey.has(key) || seen.has(key)) continue;
    seen.add(key);
    pruned.push(key);
  }
  if (pruned.length === 0) return [...items];
  const ordered: T[] = [];
  let index = 0;
  for (const item of items) {
    const key = getKey(item);
    if (!seen.has(key)) {
      ordered.push(item);
      continue;
    }
    const target = pruned[index] ?? key;
    index += 1;
    ordered.push(byKey.get(target) ?? item);
  }
  return ordered;
}

export type ChatSort = "manual" | "activity";

export interface OrderableChat {
  id: string;
  createdAt: string;
  updatedAt: string;
  lastUserMessageAt?: string | null;
  /** Client-derived message/turn activity, independent of viewing metadata. */
  activityAt?: string;
}

/**
 * Chat order within a bot. "manual" starts from newest-created first and
 * applies the stored order, so rows don't jump when a chat gets a reply;
 * "activity" is most recent conversation activity first, not metadata edits.
 */
export function orderChats<T extends OrderableChat>(chats: readonly T[], sort: ChatSort, storedOrder: readonly string[] = []): T[] {
  if (sort === "activity") {
    const at = (chat: T) => Date.parse(chat.activityAt ?? chat.lastUserMessageAt ?? chat.createdAt) || 0;
    return [...chats].sort((a, b) => at(b) - at(a) || Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
  }
  const base = [...chats].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return applyStoredOrdering(base, storedOrder, (chat) => chat.id);
}

/** Moves `key` one step within `keys` (the full visible order). Returns null at an edge or when missing. */
export function moveKey(keys: readonly string[], key: string, delta: -1 | 1): string[] | null {
  const index = keys.indexOf(key);
  const target = index + delta;
  if (index === -1 || target < 0 || target >= keys.length) return null;
  const next = [...keys];
  next[index] = keys[target]!;
  next[target] = key;
  return next;
}

/**
 * Moves `key` to `targetIndex` within `keys` (the full unpinned order).
 * Returns null when `key` is missing, `targetIndex` is not an integer, or the move is a no-op.
 */
export function reorderKey(keys: readonly string[], key: string, targetIndex: number): string[] | null {
  const from = keys.indexOf(key);
  if (from === -1 || !Number.isInteger(targetIndex)) return null;
  const clamped = Math.max(0, Math.min(keys.length - 1, targetIndex));
  if (from === clamped) return null;
  const next = [...keys];
  next.splice(from, 1);
  next.splice(clamped, 0, key);
  return next;
}

export interface PinnedChatEntry {
  botId: string;
  chatId: string;
}

/**
 * Moves `chatId` to `targetIndex` within `visibleChatIds` (the rendered pinned rows
 * for the current tab/filter) and applies that order back onto `storedPins` without
 * disturbing pins belonging to other team tabs, hidden/archived bots, or unloaded chats.
 */
export function reorderPinnedChats<T extends PinnedChatEntry>(
  storedPins: readonly T[],
  visibleChatIds: readonly string[],
  chatId: string,
  targetIndex: number,
): T[] | null {
  if (!storedPins.some((pin) => pin.chatId === chatId)) return null;
  const nextVisible = reorderKey(visibleChatIds, chatId, targetIndex);
  if (!nextVisible) return null;
  const next = applyStoredOrdering(storedPins, nextVisible, (pin) => pin.chatId);
  return next.some((pin, index) => pin.chatId !== storedPins[index]?.chatId) ? next : null;
}

/**
 * Moves `chatId` one step (`-1` up, `1` down) within `visibleChatIds` and applies the
 * result onto `storedPins` while preserving hidden/other-tab pins in their slots.
 */
export function movePinnedChat<T extends PinnedChatEntry>(
  storedPins: readonly T[],
  visibleChatIds: readonly string[],
  chatId: string,
  delta: -1 | 1,
): T[] | null {
  if (!storedPins.some((pin) => pin.chatId === chatId)) return null;
  const nextVisible = moveKey(visibleChatIds, chatId, delta);
  if (!nextVisible) return null;
  const next = applyStoredOrdering(storedPins, nextVisible, (pin) => pin.chatId);
  return next.some((pin, index) => pin.chatId !== storedPins[index]?.chatId) ? next : null;
}

export interface ReorderableBot {
  id: string;
  pinned?: boolean;
}

/**
 * Moves `botId` to `targetIndex` within `shown` (clamped to its pinned/unpinned
 * partition, or team members excluding `leadId`) and maps that partition order back
 * onto `storedOrder` without disturbing hidden/archived or other-tab bots.
 */
export function reorderBotKeys({
  storedOrder,
  shown,
  botId,
  targetIndex,
  leadId = null,
}: {
  storedOrder: readonly string[];
  shown: readonly ReorderableBot[];
  botId: string;
  targetIndex: number;
  leadId?: string | null;
}): string[] | null {
  if (!Number.isInteger(targetIndex)) return null;
  const bot = shown.find((entry) => entry.id === botId);
  if (!bot || (leadId && bot.id === leadId)) return null;
  const inPartition = (entry: ReorderableBot) =>
    leadId ? entry.id !== leadId : Boolean(entry.pinned) === Boolean(bot.pinned);
  const partition = shown.filter(inPartition);
  if (partition.length < 2) return null;

  const partitionIds = partition.map((entry) => entry.id);
  const partitionSlots: number[] = [];
  for (let i = 0; i < shown.length; i++) {
    if (inPartition(shown[i]!)) partitionSlots.push(i);
  }
  const minSlot = partitionSlots[0]!;
  const maxSlot = partitionSlots[partitionSlots.length - 1]!;
  const clamped = Math.max(minSlot, Math.min(maxSlot, targetIndex));
  let partitionTarget = partitionSlots.filter((slot) => slot <= clamped).length - 1;
  if (partitionTarget < 0) partitionTarget = 0;

  const nextPartition = reorderKey(partitionIds, botId, partitionTarget);
  if (!nextPartition) return null;
  return applyStoredOrdering(storedOrder, nextPartition, (id) => id);
}
