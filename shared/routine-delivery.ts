import { z } from "zod";
import { isSilentReply } from "./notify";

export const DeliverySchema = z.enum(["chat", "report"]);
export type Delivery = z.infer<typeof DeliverySchema>;

/** Only scheduled, opted-in turns get these ids. Old, manual and webhook messages never match. */
export function scheduledMessageId(runId: string, delivery: Delivery): string {
  return `bots-scheduled-${delivery}-${runId}`;
}

export function scheduledDelivery(message: { type?: string; messageId?: unknown; clientMessageId?: unknown }): Delivery | null {
  for (const id of [message.messageId, message.clientMessageId]) {
    const match = typeof id === "string" && /^bots-scheduled-([a-z]+)-run-[a-f0-9]{24}$/.exec(id);
    if (!match) continue;
    const parsed = DeliverySchema.safeParse(match[1]);
    if (parsed.success && parsed.data !== "chat") return parsed.data;
  }
  return null;
}

/** Empty text can also mean the timeline read failed. Never silently discard an unknown result. */
export function quietResult(delivery: Delivery, reply: string): boolean {
  return delivery !== "chat" && !!reply.trim() && (isSilentReply(reply) || /^NO_REPLAY\.?$/i.test(reply.trim()));
}

/**
 * A single, replaceable hint per chat. No prompts, reports or unbounded run list.
 * Keep previous visible activity across consecutive quiet turns, including after a restart.
 */
export const ROUTINE_VIEW = "paseo-bots.routineView";
const ViewSchema = z.object({
  runId: z.string(),
  state: z.enum(["running", "quiet", "failed"]),
  activityAt: z.string().nullable(),
  unread: z.boolean(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
});
export type RoutineView = z.infer<typeof ViewSchema>;

interface Chat {
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  status: string;
  attentionTimestamp?: string | null;
  lastUserMessageAt?: string | null;
  requiresAttention?: boolean | null;
}

export function routineView(chat: Chat): RoutineView | null {
  const value = chat.metadata?.[ROUTINE_VIEW];
  if (!value) return null;
  const parsed = ViewSchema.safeParse(value);
  if (!parsed.success) return null;
  const view = parsed.data;
  // As with a stale scheduler reservation, err on the side of showing an orphaned run.
  if (!view.endedAt && Date.now() - Date.parse(view.startedAt) > 12 * 3_600_000) return null;
  // A later user turn always takes precedence, even if its hook hasn't run yet.
  if (view.endedAt && (chat.status === "running" || Date.parse(chat.lastUserMessageAt ?? "") > Date.parse(view.endedAt))) return null;
  return view;
}

export function runningView(runId: string, startedAt: string, chat?: Chat): RoutineView {
  const previous = chat && routineView(chat);
  let activityAt = chat?.createdAt ?? null;
  if (previous) activityAt = previous.activityAt;
  else for (const time of [chat?.lastUserMessageAt, chat?.attentionTimestamp]) {
    if (time && (!activityAt || Date.parse(time) > Date.parse(activityAt))) activityAt = time;
  }
  return {
    runId, startedAt, endedAt: null, state: "running",
    activityAt,
    // A user turn ahead of us in the queue can finish after this snapshot.
    unread: chat?.status === "running" || (!!chat?.requiresAttention && (!previous || previous.unread)),
  };
}
