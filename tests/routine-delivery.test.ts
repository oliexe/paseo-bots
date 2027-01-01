import { describe, expect, it, vi } from "vitest";
import { listedChat } from "../client/chat-directory";
import { routineEntries } from "../client/chat/stream/routines";
import type { StreamEntry } from "../client/chat/stream/model";
import type { PaseoAgent } from "../client/paseo";
import { ROUTINE_LABEL } from "../shared/chat";
import { deliveryPrompt, DeliverySchema, quietResult, ROUTINE_VIEW, runningView, scheduledDelivery, scheduledMessageId } from "../shared/routine-delivery";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));

const runId = "run-" + "a".repeat(24);
const id = scheduledMessageId(runId, "report");
const now = new Date().toISOString();
const earlier = "2025-01-01T00:00:00.000Z";
const chat = { id: "chat", status: "idle", createdAt: earlier, labels: { [ROUTINE_LABEL]: "check" } };
const entry = (type: string, text: string, turnId = "check", messageId?: string): StreamEntry => ({
  provider: "test", item: { type, text, messageId }, turnId, timestamp: now, seqStart: 1, seqEnd: 1,
});
const prompt = entry("user_message", "Do the check", "check", id);
const progress = [prompt, entry("reasoning", "Plan"), entry("tool_call", "Read"), entry("assistant_message", "Working")];

describe("scheduled reports", () => {
  it("hides only explicit markers, including after intermediate text", () => {
    for (const reply of ["NO_REPLY", " NO_REPLAY ", "[SILENT]", "HEARTBEAT_OK."]) {
      const raw = [...progress, entry("assistant_message", reply)];
      expect(routineEntries(raw, false).entries).toEqual([]);
      expect(raw).toHaveLength(5);
    }
    expect(quietResult("report", "   ")).toBe(false);
    expect(quietResult("report", "NO_REPLY was unexpected")).toBe(false);
    expect(quietResult("chat", "NO_REPLY")).toBe(false);
  });

  it("does not show partial reports, or truncate the final Markdown and attachments", () => {
    const report = entry("assistant_message", "# Report\n\n" + "a".repeat(1000) + "\n[Download](file.md)");
    const raw = [...progress, report];
    expect(routineEntries(raw, true, "check")).toMatchObject({ working: true, entries: [] });
    expect(routineEntries(raw, false).entries).toEqual([report]);
    expect(routineEntries([{ ...prompt, item: { type: "user_message", clientMessageId: id } }, report], false).entries).toEqual([report]);
  });

  it("keeps permission-related cards, failures and ordinary messages, even in the same chat", () => {
    const error = entry("error", "failed");
    const card = entry("plugin", "approval");
    const human = [entry("user_message", "Explain", "human"), entry("assistant_message", "NO_REPLY", "human")];
    const manual = entry("user_message", "Manual", "manual", "bots-routine-" + runId);
    expect(routineEntries([...progress, card, error, entry("assistant_message", "NO_REPLY"), ...human, manual], false).entries)
      .toEqual([card, error, ...human, manual]);
    const steered = [...progress, entry("user_message", "Wait"), entry("assistant_message", "Reply")];
    expect(routineEntries(steered, false).entries).toEqual(steered);
  });
});

describe("scheduled delivery policies", () => {
  const unchanged = '{"routine":"unchanged"}';
  const ok = '{"routine":"ok"}';

  it("needs the correct explicit verdict and fails open on ambiguity", () => {
    expect(quietResult("changes", unchanged)).toBe(true);
    expect(quietResult("exceptions", ok)).toBe(true);
    expect(quietResult("changes", ok)).toBe(false);
    expect(quietResult("exceptions", unchanged)).toBe(false);
    for (const mode of ["changes", "exceptions"] as const) {
      for (const reply of ["", "No changes", "No exceptions", "Could not compare", '{"routine":"ok","warning":"partial"}', unchanged + "\nBut a check failed", "Here is " + ok]) {
        expect(quietResult(mode, reply)).toBe(false);
      }
      expect(quietResult(mode, "NO_REPLY")).toBe(true);
    }
  });

  it("keeps background reports in history and surfaces an explicit alert", () => {
    expect(quietResult("background", "Wrote the audit log.")).toBe(true);
    expect(quietResult("background", " [ROUTINE_ALERT] Could not reach source.")).toBe(false);
    expect(quietResult("background", "")).toBe(false);
  });

  it("scopes the instructions and the stream decision to the dispatched message", () => {
    const prompt = "Check the sources.";
    for (const mode of [undefined, "chat", "report"] as const) expect(deliveryPrompt(prompt, mode)).toBe(prompt);
    expect(deliveryPrompt(prompt, "changes")).toContain(unchanged);
    expect(deliveryPrompt(prompt, "exceptions")).toContain(ok);
    expect(deliveryPrompt(prompt, "background")).toContain("[ROUTINE_ALERT]");
    for (const mode of DeliverySchema.options) {
      const messageId = scheduledMessageId(runId, mode);
      expect(scheduledDelivery({ messageId })).toBe(mode === "chat" ? null : mode);
      const trigger = entry("user_message", prompt, "check", messageId);
      for (const reply of [ok, unchanged, "Report", "[ROUTINE_ALERT] Needs review"]) {
        const result = entry("assistant_message", reply);
        const visible = routineEntries([trigger, result], false).entries;
        expect(visible.includes(result)).toBe(!quietResult(mode, reply));
        expect(visible.includes(trigger)).toBe(mode === "chat");
      }
    }
    expect(scheduledDelivery({ messageId: "bots-scheduled-unknown-" + runId })).toBeNull();
  });
});

describe("routine chat lists", () => {
  const pending = runningView(runId, now);
  const quiet = { ...pending, state: "quiet" as const, endedAt: now };
  const list = (view: unknown, patch = {}) => listedChat({ ...chat, requiresAttention: true, metadata: { [ROUTINE_VIEW]: view }, ...patch } as unknown as PaseoAgent, now);

  it("hides new runs from creation through quiet completion but lets approvals and errors through", () => {
    expect(list(pending)).toBeNull();
    expect(list(quiet)).toBeNull();
    expect(list(pending, { pendingPermissions: [{ id: "p" }] })).not.toBeNull();
    expect(list(quiet, { status: "error" })).not.toBeNull();
    expect(list({ ...quiet, state: "failed" })?.attentionReason).toBe("error");
    expect(list(quiet, { lastUserMessageAt: "2099-01-01" })).not.toBeNull();
    expect(list(quiet, { labels: {} })).not.toBeNull();
    expect(list({ state: "quiet" })).not.toBeNull();
  });

  it("preserves prior activity and unread state in shared chats without clearing other turns", () => {
    for (const unread of [true, false]) {
      const first = runningView(runId, now, { ...chat, requiresAttention: unread });
      const second = runningView("next", now, { ...chat, requiresAttention: true, lastUserMessageAt: now, metadata: { [ROUTINE_VIEW]: { ...first, state: "quiet", endedAt: now } } });
      expect(list(second)).toMatchObject({ activityAt: earlier, requiresAttention: unread });
      expect(list(second, { requiresAttention: false })?.requiresAttention).toBe(false);
      expect(list(second, { status: "running", activeTurn: { startedAt: earlier } })?.status).toBe("running");
    }
  });
});
