import type { Bot } from "./bot";

// When a bot's reply becomes a Paseo notification. Bot chats live in background
// workspaces, which Paseo leaves out of its own notifications, so the plugin
// sends them. Pure, so the rules are unit tested.

/**
 * A reply that only says "nothing to report". Triage and heartbeat bots answer
 * this way on purpose; it never notifies.
 */
const SILENT_REPLY = /^\s*(?:NO_REPLY|\[SILENT\]|HEARTBEAT_OK|\[NO_REPLY\])\s*\.?\s*$/i;

export function isSilentReply(text: string): boolean {
  return !text.trim() || SILENT_REPLY.test(text);
}

/** Paseo truncates notification bodies at 500 characters; keep ours readable well before that. */
const BODY_CHARS = 280;

/** A reply as one plain line: no markdown markers, code fences or runs of whitespace. */
export function replyExcerpt(text: string, max = BODY_CHARS): string {
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__|\*|_|~~|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

export interface ReplyNotificationInput {
  bot: Pick<Bot, "id" | "name" | "notify">;
  chatId: string;
  chatTitle: string | null;
  /** The chat a routine started. */
  routine: boolean;
  /** Paseo already notifies for chats in a visible workspace. */
  background: boolean;
  outcome: "completed" | "failed" | "canceled";
  reply: string;
  error?: string | null;
  /** Identifies the turn, so a repeated hook can't notify twice. */
  turnId?: string | null;
}

export interface ReplyNotification {
  title: string;
  body: string;
  key: string;
  open: { type: "screen"; screenId: string; params: Record<string, string> };
}

export function replyNotification(input: ReplyNotificationInput): ReplyNotification | null {
  const { bot } = input;
  if (input.outcome === "canceled" || bot.notify === "off" || !input.background) return null;
  if (input.routine && bot.notify !== "all") return null;
  const failed = input.outcome === "failed";
  if (!failed && isSilentReply(input.reply)) return null;
  const chat = input.chatTitle?.replace(/^\[[^\]]*\]\s*/, "").trim();
  const body = failed
    ? `Couldn't finish${input.error ? `: ${replyExcerpt(input.error, 200)}` : "."}`
    : replyExcerpt(input.reply);
  return {
    title: chat ? `${bot.name} · ${chat}`.slice(0, 160) : bot.name.slice(0, 160),
    body,
    key: `reply:${input.chatId}:${input.turnId ?? replyExcerpt(input.reply, 40)}`.slice(0, 200),
    open: { type: "screen", screenId: "bot-chat", params: { botId: bot.id, chatId: input.chatId, title: bot.name.slice(0, 120) } },
  };
}
