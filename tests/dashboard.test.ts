import { describe, expect, it } from "vitest";
import { BotListUiSchema, DEFAULT_BOT_LIST_UI } from "../shared/bot";
import {
  classifyDashboardLamp,
  DELEGATION_REPORT_CUE_RE,
  delegationLinkKey,
  extractAgentMessageSender,
  matchesDashboardFilter,
  sortDashboardChats,
  TASK_HIGHLIGHT_COLORS,
  taskHighlightStyle,
} from "../shared/dashboard";

describe("dashboard shared helpers", () => {
  it("classifies status lamps with permission > error > running > attention > idle > closed priority", () => {
    expect(classifyDashboardLamp({ id: "1", status: "running", pendingPermissions: [{}] })).toMatchObject({
      kind: "permission",
      priority: 0,
      attention: true,
    });
    expect(classifyDashboardLamp({ id: "2", status: "error" })).toMatchObject({
      kind: "error",
      priority: 1,
      attention: true,
    });
    expect(classifyDashboardLamp({ id: "3", status: "initializing" })).toMatchObject({
      kind: "running",
      priority: 2,
      initializing: true,
    });
    expect(classifyDashboardLamp({ id: "4", status: "idle", requiresAttention: true })).toMatchObject({
      kind: "idle",
      priority: 3,
      attention: true,
    });
    expect(classifyDashboardLamp({ id: "5", status: "idle" })).toMatchObject({
      kind: "idle",
      priority: 4,
      attention: false,
    });
    expect(classifyDashboardLamp({ id: "6", status: "closed" })).toMatchObject({
      kind: "closed",
      priority: 5,
    });
  });

  it("filters chats by status and closed visibility", () => {
    const running = classifyDashboardLamp({ id: "1", status: "running" });
    const perm = classifyDashboardLamp({ id: "2", status: "idle", attentionReason: "permission" });
    const closed = classifyDashboardLamp({ id: "3", status: "closed" });

    expect(matchesDashboardFilter(running, "running", false)).toBe(true);
    expect(matchesDashboardFilter(perm, "attention", false)).toBe(true);
    expect(matchesDashboardFilter(closed, "all", false)).toBe(false);
    expect(matchesDashboardFilter(closed, "all", true)).toBe(true);
  });

  it("sorts pinned chats first in pin order, then by urgency and recent activity", () => {
    const chats = [
      { id: "idle-old", status: "idle", updatedAt: "2026-12-20T00:00:00Z" },
      { id: "running", status: "running", updatedAt: "2026-12-21T00:00:00Z" },
      { id: "pinned-2", status: "closed", updatedAt: "2026-12-19T00:00:00Z" },
      { id: "pinned-1", status: "idle", updatedAt: "2026-12-18T00:00:00Z" },
      { id: "idle-new", status: "idle", updatedAt: "2026-12-22T00:00:00Z" },
    ];
    const sorted = sortDashboardChats(chats, ["pinned-1", "pinned-2"]);
    expect(sorted.map((entry) => entry.chat.id)).toEqual([
      "pinned-1",
      "pinned-2",
      "running",
      "idle-new",
      "idle-old",
    ]);
  });

  it("computes highlight styles for all 4 colors in dark and light themes", () => {
    expect(TASK_HIGHLIGHT_COLORS.map((c) => c.id)).toEqual(["red", "yellow", "blue", "green"]);
    expect(taskHighlightStyle(undefined, true, false)).toBeNull();
    const darkRed = taskHighlightStyle("red", true, false);
    const darkRedHover = taskHighlightStyle("red", true, true);
    const lightGreen = taskHighlightStyle("green", false, false);
    expect(darkRed?.accentColor).toBe("#EF4444");
    expect(darkRedHover?.backgroundColor).not.toBe(darkRed?.backgroundColor);
    expect(lightGreen?.accentColor).toBe("#22C55E");
  });

  it("extracts agent-to-agent sender IDs from tool_call and paseo-message tags", () => {
    expect(
      extractAgentMessageSender({
        type: "tool_call",
        name: "agent_message",
        agentMessage: { sender: { id: "agent-a1" }, text: "Please report back after review" },
      }),
    ).toEqual({ senderId: "agent-a1", text: "Please report back after review" });

    expect(
      extractAgentMessageSender({
        type: "user_message",
        text: '请完成后反馈给我验收\n<paseo-message kind="agent-message" source-agent-id="agent-a2" />',
      }),
    ).toEqual({
      senderId: "agent-a2",
      text: '请完成后反馈给我验收\n<paseo-message kind="agent-message" source-agent-id="agent-a2" />',
    });

    expect(DELEGATION_REPORT_CUE_RE.test("完成后请发给我验收")).toBe(true);
    expect(DELEGATION_REPORT_CUE_RE.test("Please report back once verified")).toBe(true);
    expect(delegationLinkKey("parent-1", "child-1")).toBe("parent-1:child-1");
  });

  it("defaults dashboard UI fields cleanly for existing BotListUi records", () => {
    expect(DEFAULT_BOT_LIST_UI.showDashboard).toBe(true);
    expect(DEFAULT_BOT_LIST_UI.chatHighlights).toEqual({});
    expect(DEFAULT_BOT_LIST_UI.dismissedDelegations).toEqual([]);

    const parsed = BotListUiSchema.parse({ showDashboard: false, chatHighlights: { "c1": "blue" }, dismissedDelegations: ["a:b"] });
    expect(parsed.showDashboard).toBe(false);
    expect(parsed.chatHighlights).toEqual({ c1: "blue" });
    expect(parsed.dismissedDelegations).toEqual(["a:b"]);
  });
});
