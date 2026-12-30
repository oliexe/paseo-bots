import { z } from "zod";

export const TaskHighlightColorSchema = z.enum(["red", "yellow", "blue", "green"]);
export type TaskHighlightColor = z.infer<typeof TaskHighlightColorSchema>;

export interface TaskHighlightPreset {
  id: TaskHighlightColor;
  color: string;
  bgDark: string;
  bgHoverDark: string;
  borderDark: string;
  bgLight: string;
  bgHoverLight: string;
  borderLight: string;
}

export const TASK_HIGHLIGHT_COLORS: readonly TaskHighlightPreset[] = [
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
    color: "#F59E0B",
    bgDark: "rgba(245, 158, 11, 0.20)",
    bgHoverDark: "rgba(245, 158, 11, 0.28)",
    borderDark: "rgba(245, 158, 11, 0.52)",
    bgLight: "rgba(245, 158, 11, 0.16)",
    bgHoverLight: "rgba(245, 158, 11, 0.24)",
    borderLight: "rgba(245, 158, 11, 0.46)",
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

export function taskHighlightStyle(
  colorId: TaskHighlightColor | undefined,
  dark: boolean,
  hovered: boolean,
): { backgroundColor: string; borderColor: string; accentColor: string } | null {
  if (!colorId) return null;
  const preset = TASK_HIGHLIGHT_COLORS.find((item) => item.id === colorId);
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

export function delegationLinkKey(parentChatId: string, childChatId: string): string {
  return `${parentChatId}:${childChatId}`;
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

/** Classifies a bot chat into one of the five overview status lamps. */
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

export function matchesDashboardFilter(
  lamp: DashboardLampInfo,
  filter: DashboardFilter,
  showClosed: boolean,
): boolean {
  if (filter === "running") return lamp.kind === "running";
  if (filter === "attention") return lamp.kind === "permission" || lamp.kind === "error";
  if (filter === "idle") return lamp.kind === "idle";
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

const PASEO_MESSAGE_TAG_RE = /<paseo-message\b[^>]*\bsource-agent-id="([^"]+)"[^>]*>/i;

/** Deterministic verification/report-back cues when one bot chat delegates work to another. */
export const DELEGATION_REPORT_CUE_RE =
  /(验收|审阅|审查|审核|复核|核验|检查一下|看下结果|反馈|汇报|回报|回传|交回|交给我|回复我|回复给|通知我|发给我|给我看|给我确认|待.{0,6}确认|完成后.{0,12}(汇报|反馈|通知|发|回|交|验收)|做完后.{0,12}(汇报|反馈|通知|发|回|交|验收)|review|verify|report\s*back|feedback|notify\s*me|send\s*back|get\s*back\s*to)/i;

/** Extracts the sending agent ID and text from a projected timeline entry, if it is an agent-to-agent message. */
export function extractAgentMessageSender(item: unknown): { senderId: string; text: string } | null {
  if (!item || typeof item !== "object") return null;
  const entry = item as {
    type?: string;
    name?: string;
    text?: unknown;
    agentMessage?: { sender?: { id?: string } | null; text?: unknown } | null;
  };
  if (entry.type === "tool_call" && entry.name === "agent_message") {
    const senderId = entry.agentMessage?.sender?.id;
    if (typeof senderId === "string" && senderId.trim().length > 0) {
      return { senderId: senderId.trim(), text: String(entry.agentMessage?.text ?? "") };
    }
  }
  if (entry.type === "user_message" && typeof entry.text === "string") {
    const match = PASEO_MESSAGE_TAG_RE.exec(entry.text);
    if (match?.[1]) {
      return { senderId: match[1].trim(), text: entry.text };
    }
  }
  return null;
}
