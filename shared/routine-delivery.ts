import { z } from "zod";
import type { RoutineSchedule } from "./bot";
import { isSilentReply } from "./notify";

export const DeliverySchema = z.enum(["chat", "report", "changes", "exceptions", "background"]);
export type Delivery = z.infer<typeof DeliverySchema>;

export const DeliveryInput = DeliverySchema.optional().describe(
  "Choose how to deliver scheduled runs when the user requests it. Use chat for normal conversation, report for all reports, changes for changes only, exceptions for problems only, or background to hide successful reports. Webhooks use chat.",
);

const deliveryDescriptions: Record<Delivery, string> = {
  chat: "shows the full conversation",
  report: "delivers only final reports",
  changes: "delivers changes only",
  exceptions: "delivers exceptions only",
  background: "keeps successful reports in run history only",
};

export function describeDelivery(delivery: Delivery): string {
  return deliveryDescriptions[delivery];
}

export function checkDelivery(kind: RoutineSchedule["kind"], delivery?: Delivery): void {
  if (kind === "webhook" && delivery && delivery !== "chat") throw new Error("Scheduled delivery does not apply to webhooks.");
}

// A single, explicit verdict is safer than guessing from prose. The model must
// report uncertainty (including a missing comparison point) to the reader.
const UNCHANGED = '{"routine":"unchanged"}';
const OK = '{"routine":"ok"}';
const ALERT = "[ROUTINE_ALERT]";

export function deliveryPrompt(prompt: string, delivery?: Delivery): string {
  if (!delivery || delivery === "chat" || delivery === "report") return prompt;
  const instruction = delivery === "changes"
    ? `Only if you verified there were no relevant changes, reply with exactly ${UNCHANGED}. Report changes, a missing baseline, errors or uncertainty in normal text.`
    : delivery === "exceptions"
      ? `Only if you verified there were no exceptions, reply with exactly ${OK}. Report problems, incomplete checks or uncertainty in normal text.`
      : `Successful reports stay in run history. If the task failed or needs the user's attention, begin your reply with ${ALERT} and explain why.`;
  return `${prompt}\n\n[Delivery for this scheduled run only]\n${instruction}`;
}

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
  const text = reply.trim();
  if (delivery === "chat" || !text) return false;
  if (isSilentReply(text) || /^NO_REPLAY\.?$/i.test(text)) return true;
  switch (delivery) {
    case "report": return false;
    case "changes": return text === UNCHANGED;
    case "exceptions": return text === OK;
    case "background": return !text.startsWith(ALERT);
  }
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
