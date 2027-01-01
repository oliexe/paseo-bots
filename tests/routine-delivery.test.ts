import { describe, expect, it, vi } from "vitest";
import { listedChat } from "../client/chat-directory";
import { routineEntries } from "../client/chat/stream/routines";
import type { StreamEntry } from "../client/chat/stream/model";
import type { PaseoAgent } from "../client/paseo";
import { ROUTINE_LABEL } from "../shared/chat";
import { quietResult, ROUTINE_VIEW, runningView, scheduledMessageId } from "../shared/routine-delivery";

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
