import { describe, expect, it } from "vitest";
import { BotListUiSchema, DEFAULT_BOT_LIST_UI } from "../shared/bot";
import {
  CHAT_HIGHLIGHT_COLORS,
  chatHighlightStyle,
  classifyDashboardLamp,
  matchesDashboardFilter,
  MAX_CHAT_HIGHLIGHTS,
  pruneHighlightsForBot,
  pruneHighlightsForChat,
  setChatHighlight,
  sortDashboardChats,
  type ChatHighlight,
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

  it("includes requiresAttention chats in the attention filter without double-counting them as idle", () => {
    const running = classifyDashboardLamp({ id: "1", status: "running" });
    const perm = classifyDashboardLamp({ id: "2", status: "idle", attentionReason: "permission" });
    const err = classifyDashboardLamp({ id: "3", status: "error" });
    const review = classifyDashboardLamp({ id: "4", status: "idle", requiresAttention: true });
    const idle = classifyDashboardLamp({ id: "5", status: "idle" });
    const closed = classifyDashboardLamp({ id: "6", status: "closed" });

    expect(matchesDashboardFilter(running, "running", false)).toBe(true);
    expect(matchesDashboardFilter(perm, "attention", false)).toBe(true);
    expect(matchesDashboardFilter(err, "attention", false)).toBe(true);
    expect(matchesDashboardFilter(review, "attention", false)).toBe(true);
    expect(matchesDashboardFilter(review, "idle", false)).toBe(false);
    expect(matchesDashboardFilter(idle, "idle", false)).toBe(true);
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

  it("defaults showDashboard to false and chatHighlights to empty in BotListUiSchema", () => {
    expect(DEFAULT_BOT_LIST_UI.showDashboard).toBe(false);
    expect(DEFAULT_BOT_LIST_UI.chatHighlights).toEqual([]);
    expect(BotListUiSchema.parse({}).showDashboard).toBe(false);
    expect(BotListUiSchema.parse({ showDashboard: true }).showDashboard).toBe(true);
  });

  it("computes highlight styles for all 4 colors in dark and light themes", () => {
    expect(CHAT_HIGHLIGHT_COLORS.map((c) => c.id)).toEqual(["red", "yellow", "blue", "green"]);
    expect(chatHighlightStyle(undefined, true, false)).toBeNull();
    const darkRed = chatHighlightStyle("red", true, false);
    const darkRedHover = chatHighlightStyle("red", true, true);
    const lightGreen = chatHighlightStyle("green", false, false);
    expect(darkRed?.accentColor).toBe("#EF4444");
    expect(darkRedHover?.backgroundColor).not.toBe(darkRed?.backgroundColor);
    expect(lightGreen?.accentColor).toBe("#22C55E");
  });

  it("sets, updates, clears, caps, and prunes chat highlights on archive and bot delete", () => {
    let list: ChatHighlight[] = [];
    list = setChatHighlight(list, "bot-a", "chat-1", "red");
    list = setChatHighlight(list, "bot-a", "chat-2", "blue");
    list = setChatHighlight(list, "bot-b", "chat-3", "green");
    expect(list).toEqual([
      { botId: "bot-a", chatId: "chat-1", color: "red" },
      { botId: "bot-a", chatId: "chat-2", color: "blue" },
      { botId: "bot-b", chatId: "chat-3", color: "green" },
    ]);

    // Updating replaces existing entry and moves it to most recent.
    list = setChatHighlight(list, "bot-a", "chat-1", "yellow");
    expect(list.find((entry) => entry.chatId === "chat-1")?.color).toBe("yellow");
    expect(list).toHaveLength(3);

    // Clearing removes the entry.
    expect(setChatHighlight(list, "bot-a", "chat-2", null).map((e) => e.chatId)).toEqual(["chat-3", "chat-1"]);

    // Pruning on archive and bot delete.
    expect(pruneHighlightsForChat(list, "chat-3").map((e) => e.chatId)).toEqual(["chat-2", "chat-1"]);
    expect(pruneHighlightsForBot(list, "bot-a").map((e) => e.chatId)).toEqual(["chat-3"]);

    // Cap enforcement in setChatHighlight and Zod schema .max().
    let full: ChatHighlight[] = [];
    for (let i = 0; i < MAX_CHAT_HIGHLIGHTS + 5; i++) {
      full = setChatHighlight(full, "bot-a", `chat-${i}`, "blue");
    }
    expect(full).toHaveLength(MAX_CHAT_HIGHLIGHTS);
    expect(full[0]?.chatId).toBe("chat-5");
    expect(BotListUiSchema.safeParse({ chatHighlights: full }).success).toBe(true);
    expect(
      BotListUiSchema.safeParse({
        chatHighlights: [...full, { botId: "bot-a", chatId: "overflow", color: "red" }],
      }).success,
    ).toBe(false);
  });
});
