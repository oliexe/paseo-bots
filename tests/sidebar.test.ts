import { describe, expect, it } from "vitest";
import { pixelAvatar } from "../shared/avatar";
import { darkBackground } from "../shared/pixel";
import { botSettings, BotListUiSchema, DEFAULT_BOT_LIST_UI } from "../shared/bot";
import { agentWaitingOn, aggregateBuckets, applyStoredOrdering, bucketRank, chatBucket, moveKey, movePinnedChat, orderChats, reorderBotKeys, reorderKey, reorderPinnedChats } from "../shared/sidebar";

describe("agentWaitingOn", () => {
  it("reads waitingOn and falls back to backgroundWork counts", () => {
    expect(agentWaitingOn(null)).toBe(0);
    expect(agentWaitingOn({ waitingOn: 2 })).toBe(2);
    expect(agentWaitingOn({ waitingOn: 1.9 })).toBe(1);
    expect(agentWaitingOn({ backgroundWork: { runningCount: 3, count: 5 } })).toBe(3);
    expect(agentWaitingOn({ backgroundWork: { count: 2 } })).toBe(2);
    // Like Paseo, a 0 is an answer: no fallthrough to the next field.
    expect(agentWaitingOn({ waitingOn: 0, backgroundWork: { runningCount: 3 } })).toBe(0);
    expect(agentWaitingOn({ backgroundWork: { runningCount: 0, count: 2 } })).toBe(0);
    expect(agentWaitingOn({ waitingOn: -1, backgroundWork: { runningCount: Number.NaN, count: 0 } })).toBe(0);
  });
});

describe("chatBucket", () => {
  const base = { status: "idle", pendingPermissions: [], requiresAttention: false, attentionReason: null };

  it("puts a pending permission above an error", () => {
    expect(chatBucket({ ...base, status: "error", pendingPermissions: [{}] })).toBe("needs_input");
    expect(chatBucket({ ...base, attentionReason: "permission" })).toBe("needs_input");
  });

  it("maps errors, running, waiting and unread replies like Paseo", () => {
    expect(chatBucket({ ...base, status: "error" })).toBe("failed");
    expect(chatBucket({ ...base, attentionReason: "error" })).toBe("failed");
    expect(chatBucket({ ...base, status: "running", requiresAttention: true })).toBe("running");
    expect(chatBucket({ ...base, waitingOn: 1, requiresAttention: true })).toBe("waiting");
    expect(chatBucket({ ...base, backgroundWork: { runningCount: 2 } })).toBe("waiting");
    expect(chatBucket({ ...base, status: "running", waitingOn: 1 })).toBe("running");
    expect(chatBucket({ ...base, status: "error", waitingOn: 1 })).toBe("failed");
    expect(chatBucket({ ...base, requiresAttention: true })).toBe("attention");
  });

  it("does not treat initializing as running", () => {
    expect(chatBucket({ ...base, status: "initializing" })).toBe("done");
  });
});

describe("aggregateBuckets", () => {
  it("keeps the most urgent, with active work above attention", () => {
    expect(aggregateBuckets(["attention", "waiting", "done"])).toBe("waiting");
    expect(aggregateBuckets(["waiting", "running", "done"])).toBe("running");
    expect(aggregateBuckets(["attention", "running", "done"])).toBe("running");
    expect(aggregateBuckets(["running", "failed"])).toBe("failed");
    expect(aggregateBuckets(["failed", "needs_input"])).toBe("needs_input");
    expect(aggregateBuckets([])).toBe("done");
  });

  it("orders bucketRank from most urgent to done", () => {
    const ordered = ["needs_input", "failed", "running", "waiting", "attention", "done"] as const;
    expect(ordered.map(bucketRank)).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe("applyStoredOrdering", () => {
  const key = (item: string) => item;

  it("reorders stored items within their own slots and leaves new ones in place", () => {
    expect(applyStoredOrdering(["new", "a", "b", "c"], ["c", "a", "b"], key)).toEqual(["new", "c", "a", "b"]);
  });

  it("ignores unknown and duplicate keys", () => {
    expect(applyStoredOrdering(["a", "b"], ["x", "b", "b", "a"], key)).toEqual(["b", "a"]);
    expect(applyStoredOrdering(["a", "b"], ["x"], key)).toEqual(["a", "b"]);
  });
});

describe("orderChats", () => {
  const chat = (id: string, createdAt: string, activityAt: string) => ({ id, createdAt, updatedAt: activityAt, activityAt });
  const chats = [chat("old", "2026-01-01T00:00:00Z", "2026-03-01T00:00:00Z"), chat("new", "2026-02-01T00:00:00Z", "2026-02-02T00:00:00Z")];

  it("sorts manual order newest-created first so replies don't reshuffle rows", () => {
    expect(orderChats(chats, "manual").map((entry) => entry.id)).toEqual(["new", "old"]);
    expect(orderChats(chats, "manual", ["old", "new"]).map((entry) => entry.id)).toEqual(["old", "new"]);
  });

  it("sorts by last activity when asked", () => {
    expect(orderChats(chats, "activity").map((entry) => entry.id)).toEqual(["old", "new"]);
  });
});

describe("moveKey", () => {
  it("swaps with the neighbour and stops at the edges", () => {
    expect(moveKey(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveKey(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveKey(["a", "b"], "a", -1)).toBeNull();
    expect(moveKey(["a", "b"], "z", 1)).toBeNull();
  });
});

describe("reorderKey", () => {
  it("moves an item to an arbitrary index without mutating the input", () => {
    const keys = ["a", "b", "c", "d"];
    expect(reorderKey(keys, "a", 2)).toEqual(["b", "c", "a", "d"]);
    expect(reorderKey(keys, "d", 1)).toEqual(["a", "d", "b", "c"]);
    expect(reorderKey(keys, "a", 99)).toEqual(["b", "c", "d", "a"]);
    expect(reorderKey(keys, "c", -5)).toEqual(["c", "a", "b", "d"]);
    expect(keys).toEqual(["a", "b", "c", "d"]);
  });

  it("preserves hidden siblings past the sidebar group limit", () => {
    const full = Array.from({ length: 24 }, (_, i) => `c${i}`);
    const next = reorderKey(full, "c1", 19)!;
    expect(next.slice(18)).toEqual(["c19", "c1", "c20", "c21", "c22", "c23"]);
  });

  it("returns null on no-op, missing keys or invalid indices", () => {
    expect(reorderKey(["a", "b", "c"], "b", 1)).toBeNull();
    expect(reorderKey(["a", "b", "c"], "missing", 0)).toBeNull();
    expect(reorderKey(["a", "b", "c"], "a", 1.5)).toBeNull();
    expect(reorderKey(["a"], "a", 0)).toBeNull();
  });
});

describe("reorderPinnedChats and movePinnedChat", () => {
  const pin = (botId: string, chatId: string) => ({ botId, chatId });

  it("reorders visible pinned chats while preserving hidden, other-tab, and unloaded pins in place", () => {
    const stored = [
      pin("other-tab", "o1"),
      pin("a", "p1"),
      pin("ghost", "g1"),
      pin("b", "p2"),
      pin("arch", "ar1"),
      pin("a", "p3"),
    ];
    const visible = ["p1", "p2", "p3"];

    expect(reorderPinnedChats(stored, visible, "p1", 2)).toEqual([
      pin("other-tab", "o1"),
      pin("b", "p2"),
      pin("ghost", "g1"),
      pin("a", "p3"),
      pin("arch", "ar1"),
      pin("a", "p1"),
    ]);
    expect(reorderPinnedChats(stored, visible, "p3", 0)).toEqual([
      pin("other-tab", "o1"),
      pin("a", "p3"),
      pin("ghost", "g1"),
      pin("a", "p1"),
      pin("arch", "ar1"),
      pin("b", "p2"),
    ]);
    expect(reorderPinnedChats(stored, visible, "p1", 99)).toEqual([
      pin("other-tab", "o1"),
      pin("b", "p2"),
      pin("ghost", "g1"),
      pin("a", "p3"),
      pin("arch", "ar1"),
      pin("a", "p1"),
    ]);
    expect(reorderPinnedChats(stored, visible, "p2", 1)).toBeNull();
    expect(reorderPinnedChats(stored, visible, "missing", 0)).toBeNull();
    expect(reorderPinnedChats(stored, visible, "p1", 1.5)).toBeNull();
  });

  it("moves a visible pinned chat one step up or down and stops at edges", () => {
    const stored = [pin("hidden", "h1"), pin("a", "p1"), pin("b", "p2"), pin("ghost", "g1"), pin("a", "p3")];
    const visible = ["p1", "p2", "p3"];

    expect(movePinnedChat(stored, visible, "p2", -1)).toEqual([
      pin("hidden", "h1"),
      pin("b", "p2"),
      pin("a", "p1"),
      pin("ghost", "g1"),
      pin("a", "p3"),
    ]);
    expect(movePinnedChat(stored, visible, "p2", 1)).toEqual([
      pin("hidden", "h1"),
      pin("a", "p1"),
      pin("a", "p3"),
      pin("ghost", "g1"),
      pin("b", "p2"),
    ]);
    expect(movePinnedChat(stored, visible, "p1", -1)).toBeNull();
    expect(movePinnedChat(stored, visible, "p3", 1)).toBeNull();
    expect(movePinnedChat(stored, visible, "missing", 1)).toBeNull();
    expect(movePinnedChat(stored.filter((entry) => entry.chatId !== "p2"), visible, "p2", 1)).toBeNull();
  });

  it("preserves pinned chats beyond SIDEBAR_GROUP_LIMIT and rejects stale unpinned ids", () => {
    const stored = Array.from({ length: 22 }, (_, i) => pin("a", `p${i}`));
    const visible = stored.map((entry) => entry.chatId);

    const moved = reorderPinnedChats(stored, visible, "p0", 19)!;
    expect(moved.map((entry) => entry.chatId).slice(18)).toEqual(["p19", "p0", "p20", "p21"]);
    expect(reorderPinnedChats(stored.slice(1), visible, "p0", 2)).toBeNull();
    expect(reorderPinnedChats(stored, ["p0", "p1"], "p0", 1)?.slice(0, 2).map((entry) => entry.chatId)).toEqual(["p1", "p0"]);
    expect(reorderPinnedChats([pin("a", "p0"), pin("a", "p1")], ["p0", "x"], "p0", 1)).toBeNull();
  });
});

describe("reorderBotKeys", () => {
  it("reorders visible bots inside their pinned/unpinned partition while preserving hidden slots", () => {
    const storedOrder = ["t1", "arch", "u1", "p1", "u2", "p2", "u3"];
    const shown = [
      { id: "p1", pinned: true },
      { id: "p2", pinned: true },
      { id: "u1", pinned: false },
      { id: "u2", pinned: false },
      { id: "u3", pinned: false },
    ];
    expect(reorderBotKeys({ storedOrder, shown, botId: "u1", targetIndex: 4 })).toEqual([
      "t1",
      "arch",
      "u2",
      "p1",
      "u3",
      "p2",
      "u1",
    ]);
    // Unpinned bot clamped at unpinned start (cannot cross into pinned)
    expect(reorderBotKeys({ storedOrder, shown, botId: "u3", targetIndex: 0 })).toEqual([
      "t1",
      "arch",
      "u3",
      "p1",
      "u1",
      "p2",
      "u2",
    ]);
    expect(reorderBotKeys({ storedOrder, shown, botId: "u1", targetIndex: 0 })).toBeNull();
    // Pinned bot cannot cross into unpinned
    expect(reorderBotKeys({ storedOrder, shown, botId: "p1", targetIndex: 4 })).toEqual([
      "t1",
      "arch",
      "u1",
      "p2",
      "u2",
      "p1",
      "u3",
    ]);
  });

  it("keeps a team lead fixed at the top and preserves archived team members", () => {
    const storedOrder = ["arch_m", "m1", "lead", "m2", "m3"];
    const shown = [
      { id: "lead", pinned: false },
      { id: "m1", pinned: false },
      { id: "m2", pinned: false },
      { id: "m3", pinned: false },
    ];
    expect(reorderBotKeys({ storedOrder, shown, botId: "lead", targetIndex: 2, leadId: "lead" })).toBeNull();
    expect(reorderBotKeys({ storedOrder, shown, botId: "m3", targetIndex: 0, leadId: "lead" })).toEqual([
      "arch_m",
      "m3",
      "lead",
      "m1",
      "m2",
    ]);
    expect(reorderBotKeys({ storedOrder, shown, botId: "m1", targetIndex: 0, leadId: "lead" })).toBeNull();
  });

  it("returns null for missing bots, single-bot partitions, or non-integer targets", () => {
    const shown = [
      { id: "p1", pinned: true },
      { id: "u1", pinned: false },
      { id: "u2", pinned: false },
    ];
    expect(reorderBotKeys({ storedOrder: ["p1", "u1", "u2"], shown, botId: "p1", targetIndex: 2 })).toBeNull();
    expect(reorderBotKeys({ storedOrder: ["p1", "u1", "u2"], shown, botId: "missing", targetIndex: 1 })).toBeNull();
    expect(reorderBotKeys({ storedOrder: ["p1", "u1", "u2"], shown, botId: "u1", targetIndex: 1.5 })).toBeNull();
  });
});

describe("bot list UI state", () => {
  it("is optional in the settings document and fills its defaults", () => {
    expect(botSettings.schema.parse({}).ui).toBeUndefined();
    expect(botSettings.schema.parse({ ui: {} }).ui).toEqual(DEFAULT_BOT_LIST_UI);
    expect(DEFAULT_BOT_LIST_UI).toEqual({
      collapsed: [],
      pinnedCollapsed: false,
      pinnedChats: [],
      sidebarBots: [],
      showDashboard: false,
      chatOrder: {},
      chatSort: "manual",
      showArchived: false,
      pinnedOpen: "bots",
      tab: null,
      listWidth: 320,
      panelWidth: 320,
    });
  });

  it("rejects an unknown sort", () => {
    expect(BotListUiSchema.safeParse({ chatSort: "alphabetical" }).success).toBe(false);
  });
});

describe("dark avatar backgrounds", () => {
  const luminance = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  };

  it("darkens pastel backgrounds and keeps the sprite", () => {
    for (let palette = 0; palette < 12; palette++) {
      const light = pixelAvatar("seed", palette);
      const dark = pixelAvatar("seed", palette, { dark: true });
      expect(dark.rows).toEqual(light.rows);
      expect(luminance(dark.background)).toBeLessThan(0.3);
    }
  });

  it("leaves already dark backgrounds alone", () => {
    expect(darkBackground({ body: "#93C5FD", background: "#0F172A" })).toBe("#0F172A");
  });

  it("is unchanged without the option", () => {
    expect(pixelAvatar("abc")).toEqual(pixelAvatar("abc", null, {}));
  });
});

import { CENTER_MIN_WIDTH, fitColumns, isTouchLayout } from "../shared/layout";

describe("fitColumns", () => {
  it("keeps the chat at least 400 wide, shrinking the panel before the list", () => {
    expect(fitColumns(1600, 320, 320)).toEqual({ list: 320, panel: 320 });
    const tight = fitColumns(1000, 320, 320);
    expect(tight).toEqual({ list: 320, panel: 280 });
    expect(1000 - tight.list - tight.panel!).toBeGreaterThanOrEqual(CENTER_MIN_WIDTH);
    expect(fitColumns(800, 320, 320)).toEqual({ list: 200, panel: 240 });
    expect(fitColumns(900, 700, null)).toEqual({ list: 500, panel: null });
  });
});

import { grayscaleAvatar, SPLASH_LINEUP, spriteAvatar } from "../shared/avatar";

describe("splash lineup", () => {
  it("has six different creatures, drawn in grays", () => {
    expect(new Set(SPLASH_LINEUP.map((entry) => entry.sprite)).size).toBe(6);
    const gray = grayscaleAvatar(spriteAvatar("cat", 5));
    const colours = [gray.background, ...gray.rows.flat().flatMap((run) => (run.color ? [run.color] : []))];
    for (const colour of colours) expect(colour).toMatch(/^#([0-9a-f]{2})\1\1$/);
  });
});

import { readFileSync } from "node:fs";
import { PLUGIN_VERSION } from "../shared/version";

describe("plugin version", () => {
  it("matches package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(PLUGIN_VERSION).toBe(pkg.version);
  });
});

describe("isTouchLayout", () => {
  // An iPad in the browser gets the wide web layout but can only touch: its row actions
  // (new chat, the bot menu) were hidden behind a hover it cannot do.
  it("treats a wide web layout with a touch screen as touch", () => {
    expect(isTouchLayout({ compact: false, platform: "web" }, true)).toBe(true);
  });

  it("keeps hover-revealed actions for a wide web layout with only a mouse", () => {
    expect(isTouchLayout({ compact: false, platform: "web" }, false)).toBe(false);
  });

  it("treats phones and native apps as touch", () => {
    expect(isTouchLayout({ compact: true, platform: "web" }, false)).toBe(true);
    expect(isTouchLayout({ compact: false, platform: "ios" }, false)).toBe(true);
  });
});


describe("activity ignores viewing metadata", () => {
  it("does not promote an older conversation when opening it updates updatedAt", () => {
    const old = { id: "viewed", createdAt: "2026-01-01", lastUserMessageAt: "2026-01-03", updatedAt: "2026-01-04" };
    const recent = { id: "recent", createdAt: "2026-01-02", lastUserMessageAt: "2026-01-10", updatedAt: "2026-01-11" };
    expect(orderChats([old, recent], "activity").map(x => x.id)).toEqual(["recent", "viewed"]);
    expect(orderChats([{ ...old, updatedAt: "2026-02-01" }, recent], "activity").map(x => x.id)).toEqual(["recent", "viewed"]);
  });
});
