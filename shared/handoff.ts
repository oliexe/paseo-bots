import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { BOT_LABEL } from "./bot";

export const ASKED_BY_LABEL = "paseo-bots.asked-by";
export const ASKED_IN_LABEL = "paseo-bots.asked-in";
export const ASK_NOTIFY_LABEL = "paseo-bots.notify";
export const HANDOFF_REQUEST_METADATA = "paseo-bots.handoff-request";
export const HandoffRequestSchema = z.object({
  requesterBotId: z.string().min(1).max(200),
  requesterAgentId: z.string().min(1).max(200),
  notify: z.boolean(),
  requestId: z.string().min(1).max(200).optional(),
});
export type HandoffRequest = z.infer<typeof HandoffRequestSchema>;
/** Longest answer ask_bot quotes back to the asking chat; completion reports use the same cap. */
export const REPLY_MAX = 8_000;

/**
 * The bot chat a project agent reports to. Bots writes it on an agent a bot chat created and, for a
 * worktree, on that agent's workspace; agent metadata survives `paseo agent detach`. Any daemon client
 * can also set it with `setMetadata`, so reports keep the boundary header and go only to a live bot
 * chat of an active bot.
 */
export const REPORT_TO_METADATA = "paseo-bots.report-to";
/**
 * The same bot chat id as a label, so the chat can list its delegated agents after
 * `paseo agent detach` drops `paseo.parent-agent-id` (Paseo lists agents by label, not metadata).
 */
export const REPORT_TO_CHAT_LABEL = "paseo-bots.report-to-chat";
/** An agent labeled `paseo-bots.report-on-finish=false` never reports. */
export const REPORT_ON_FINISH_LABEL = "paseo-bots.report-on-finish";
export const ReportToSchema = z.object({ chatId: z.string().min(1).max(200), markedAt: z.string().datetime() });
export type ReportTo = z.infer<typeof ReportToSchema>;

export function reportTo(metadata: Readonly<Record<string, unknown>> | null | undefined): ReportTo | null {
  const parsed = ReportToSchema.safeParse(metadata?.[REPORT_TO_METADATA]);
  return parsed.success ? parsed.data : null;
}

/** Serializes a handoff request into a plain JSON object suitable for agent metadata. */
export function handoffRequestMetadata(request: HandoffRequest): Record<string, string | boolean> {
  const value: Record<string, string | boolean> = {
    requesterBotId: request.requesterBotId,
    requesterAgentId: request.requesterAgentId,
    notify: request.notify,
  };
  if (request.requestId) value.requestId = request.requestId;
  return value;
}

/** Whether two handoff requests refer to the same delegation request. */
export function sameHandoffRequest(
  a: Pick<HandoffRequest, "requesterBotId" | "requesterAgentId" | "requestId">,
  b: Pick<HandoffRequest, "requesterBotId" | "requesterAgentId" | "requestId">,
): boolean {
  if (a.requestId || b.requestId) return a.requestId === b.requestId;
  return a.requesterBotId === b.requesterBotId && a.requesterAgentId === b.requesterAgentId;
}

/** Labels identify the delegating bot permanently; metadata routes a later request. */
export function handoffRequest(labels: Record<string, string> | undefined, metadata?: Readonly<Record<string, unknown>>): HandoffRequest | null {
  if (!labels?.[BOT_LABEL] || !labels[ASKED_BY_LABEL]) return null;
  if (metadata?.[HANDOFF_REQUEST_METADATA] !== undefined) {
    const parsed = HandoffRequestSchema.safeParse(metadata[HANDOFF_REQUEST_METADATA]);
    return parsed.success && parsed.data.requesterBotId === labels[ASKED_BY_LABEL] ? parsed.data : null;
  }
  return labels[ASKED_IN_LABEL] ? { requesterBotId: labels[ASKED_BY_LABEL]!, requesterAgentId: labels[ASKED_IN_LABEL]!, notify: labels[ASK_NOTIFY_LABEL] === "true" } : null;
}

export const HandoffStatusSchema = z.object({
  state: z.enum(["running", "permission", "error", "finished", "archived"]),
  reply: z.string().max(6000),
  error: z.string().max(1000).nullable(),
});
export type HandoffStatus = z.infer<typeof HandoffStatusSchema>;
export const HandoffCardSchema = z.object({
  requesterBotId: z.string().min(1).max(200),
  requesterAgentId: z.string().min(1).max(200),
  targetBotId: z.string().min(1).max(200),
  targetAgentId: z.string().min(1).max(200),
  targetName: z.string().min(1).max(200),
  request: z.string().max(600),
  createdAt: z.string(),
  status: HandoffStatusSchema,
});
export type HandoffCard = z.infer<typeof HandoffCardSchema>;
export const HANDOFF_CARD = { kind: "bot-handoff", version: 1 } as const;

export const handoffStatusRpc = defineRpc({
  name: "bots.handoffs.status",
  input: z.object({ requesterAgentId: z.string().min(1).max(200), targetAgentId: z.string().min(1).max(200) }).strict(),
  output: z.object({ status: HandoffStatusSchema.nullable() }),
});

export function handoffSearchText(card: HandoffCard): string {
  return [card.targetName, card.request, card.status.reply, card.status.error ?? ""].join("\n");
}
