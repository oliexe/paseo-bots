import { z } from "zod";

export const MAX_CHAT_HIGHLIGHTS = 200;

export const ChatHighlightColorSchema = z.enum(["red", "yellow", "blue", "green"]);
export type ChatHighlightColor = z.infer<typeof ChatHighlightColorSchema>;

export const ChatHighlightSchema = z.object({
  botId: z.string(),
  chatId: z.string(),
  color: ChatHighlightColorSchema,
});
export type ChatHighlight = z.infer<typeof ChatHighlightSchema>;

export interface ChatHighlightPreset {
  id: ChatHighlightColor;
  color: string;
  bgDark: string;
  bgHoverDark: string;
  borderDark: string;
  bgLight: string;
  bgHoverLight: string;
  borderLight: string;
}

export const CHAT_HIGHLIGHT_COLORS: readonly ChatHighlightPreset[] = [
  {
    id: "red",
    color: "#EF4444",
    bgDark: "rgba(239, 68, 68, 0.20)",
    bgHoverDark: "rgba(239, 68, 68, 0.28)",
    borderDark: "rgba(239, 68, 68, 0.52)",
    bgLight: "rgba(239, 68, 68, 0.13)",
    bgHoverLight: "rgba(239, 68, 68, 0.20)",
    borderLight: "rgba(239, 68, 68, 0.42)",
  },
  {
    id: "yellow",
    color: "#E09100",
    bgDark: "rgba(245, 158, 11, 0.20)",
    bgHoverDark: "rgba(245, 158, 11, 0.28)",
    borderDark: "rgba(245, 158, 11, 0.52)",
    bgLight: "rgba(245, 158, 11, 0.16)",
    bgHoverLight: "rgba(245, 158, 11, 0.24)",
    borderLight: "rgba(217, 119, 6, 0.46)",
  },
  {
    id: "blue",
    color: "#3B82F6",
    bgDark: "rgba(59, 130, 246, 0.20)",
    bgHoverDark: "rgba(59, 130, 246, 0.28)",
    borderDark: "rgba(59, 130, 246, 0.52)",
    bgLight: "rgba(59, 130, 246, 0.13)",
    bgHoverLight: "rgba(59, 130, 246, 0.20)",
    borderLight: "rgba(59, 130, 246, 0.42)",
  },
  {
    id: "green",
    color: "#22C55E",
    bgDark: "rgba(34, 197, 94, 0.20)",
    bgHoverDark: "rgba(34, 197, 94, 0.28)",
    borderDark: "rgba(34, 197, 94, 0.52)",
    bgLight: "rgba(34, 197, 94, 0.13)",
    bgHoverLight: "rgba(34, 197, 94, 0.20)",
    borderLight: "rgba(34, 197, 94, 0.42)",
  },
] as const;

export function chatHighlightStyle(
  colorId: ChatHighlightColor | undefined,
  dark: boolean,
  hovered: boolean,
): { backgroundColor: string; borderColor: string; accentColor: string } | null {
  if (!colorId) return null;
  const preset = CHAT_HIGHLIGHT_COLORS.find((item) => item.id === colorId);
  if (!preset) return null;
  return {
    backgroundColor: dark
      ? hovered
        ? preset.bgHoverDark
        : preset.bgDark
      : hovered
        ? preset.bgHoverLight
        : preset.bgLight,
    borderColor: dark ? preset.borderDark : preset.borderLight,
    accentColor: preset.color,
  };
}

/** Sets or clears a chat's highlight color, evicting the oldest entries past MAX_CHAT_HIGHLIGHTS. */
export function setChatHighlight(
  highlights: readonly ChatHighlight[],
  botId: string,
  chatId: string,
  color: ChatHighlightColor | null,
): ChatHighlight[] {
  const without = highlights.filter((entry) => entry.chatId !== chatId);
  if (!color) return without;
  const next = [...without, { botId, chatId, color }];
  return next.length > MAX_CHAT_HIGHLIGHTS ? next.slice(next.length - MAX_CHAT_HIGHLIGHTS) : next;
}

export function pruneHighlightsForBot(highlights: readonly ChatHighlight[], botId: string): ChatHighlight[] {
  return highlights.filter((entry) => entry.botId !== botId);
}

export function pruneHighlightsForChat(highlights: readonly ChatHighlight[], chatId: string): ChatHighlight[] {
  return highlights.filter((entry) => entry.chatId !== chatId);
}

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
