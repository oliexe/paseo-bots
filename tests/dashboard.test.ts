import { describe, expect, it } from "vitest";
import { BotListUiSchema, DEFAULT_BOT_LIST_UI } from "../shared/bot";
import {
  classifyDashboardLamp,
  matchesDashboardFilter,
  sortDashboardChats,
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

  it("defaults showDashboard to false (opt-in) in BotListUiSchema", () => {
    expect(DEFAULT_BOT_LIST_UI.showDashboard).toBe(false);
    expect(BotListUiSchema.parse({}).showDashboard).toBe(false);
    expect(BotListUiSchema.parse({ showDashboard: true }).showDashboard).toBe(true);
  });
});
