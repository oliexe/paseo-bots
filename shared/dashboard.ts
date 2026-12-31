export type DashboardLampKind = "permission" | "error" | "running" | "idle" | "closed";
export type DashboardFilter = "all" | "running" | "attention" | "idle";

export interface DashboardLampInfo {
  kind: DashboardLampKind;
  priority: number;
  attention: boolean;
  initializing: boolean;
}

export interface DashboardChatLike {
  id: string;
  status: string;
  pendingPermissions?: readonly unknown[] | null;
  requiresAttention?: boolean | null;
  attentionReason?: string | null;
  activityAt?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
}

/** Classifies a bot chat into one of the overview status lamps. */
export function classifyDashboardLamp(chat: DashboardChatLike): DashboardLampInfo {
  if ((chat.pendingPermissions?.length ?? 0) > 0 || chat.attentionReason === "permission") {
    return { kind: "permission", priority: 0, attention: true, initializing: false };
  }
  if (chat.status === "error" || chat.attentionReason === "error") {
    return { kind: "error", priority: 1, attention: true, initializing: false };
  }
  if (chat.status === "running" || chat.status === "initializing") {
    return { kind: "running", priority: 2, attention: false, initializing: chat.status === "initializing" };
  }
  if (chat.status === "closed") {
    return { kind: "closed", priority: 5, attention: false, initializing: false };
  }
  if (chat.requiresAttention) {
    return { kind: "idle", priority: 3, attention: true, initializing: false };
  }
  return { kind: "idle", priority: 4, attention: false, initializing: false };
}

/**
 * Matches a chat against the active toolbar filter.
 * "attention" covers permission prompts, errors, and chats with requiresAttention ("needs you" / "ready to review").
 */
export function matchesDashboardFilter(
  lamp: DashboardLampInfo,
  filter: DashboardFilter,
  showClosed: boolean,
): boolean {
  if (filter === "running") return lamp.kind === "running";
  if (filter === "attention") return lamp.attention;
  if (filter === "idle") return lamp.kind === "idle" && !lamp.attention;
  return showClosed || lamp.kind !== "closed";
}

/** Orders chats for a dashboard card: pinned first (in pin order), then urgency, then latest activity. */
export function sortDashboardChats<T extends DashboardChatLike>(
  chats: readonly T[],
  pinnedIds: readonly string[],
): { chat: T; lamp: DashboardLampInfo; pinned: boolean }[] {
  const pinIndex = new Map<string, number>();
  pinnedIds.forEach((id, index) => {
    if (!pinIndex.has(id)) pinIndex.set(id, index);
  });
  return chats
    .map((chat) => ({ chat, lamp: classifyDashboardLamp(chat), pinned: pinIndex.has(chat.id) }))
    .sort((a, b) => {
      const pinA = pinIndex.get(a.chat.id);
      const pinB = pinIndex.get(b.chat.id);
      if (pinA !== undefined && pinB !== undefined) return pinA - pinB;
      if (pinA !== undefined) return -1;
      if (pinB !== undefined) return 1;
      if (a.lamp.priority !== b.lamp.priority) return a.lamp.priority - b.lamp.priority;
      const atA = Date.parse(a.chat.activityAt || a.chat.updatedAt || a.chat.createdAt || "") || 0;
      const atB = Date.parse(b.chat.activityAt || b.chat.updatedAt || b.chat.createdAt || "") || 0;
      return atB - atA || a.chat.id.localeCompare(b.chat.id);
    });
}
