import { describe, expect, it, vi } from "vitest";
import { pinnedBotScreen, runBotShortcut, setBotShortcut, shortcutBot } from "../client/screen-navigation";

const bots = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta", archived: true },
  { id: "c", name: "Gamma" },
];

describe("open latest bot chat shortcut (#123)", () => {
  it("goes to the first pinned bot, skipping pinned bots that are archived or gone", () => {
    expect(shortcutBot(bots, ["missing", "b", "c", "a"])?.id).toBe("c");
  });

  it("goes to the first bot in the list when none is pinned", () => {
    expect(shortcutBot(bots, [])?.id).toBe("a");
    expect(shortcutBot([{ id: "x", archived: true }, ...bots], ["b"])?.id).toBe("a");
  });

  it("opens the Bots screen when there are no bots", () => {
    expect(shortcutBot([], ["a"])).toBeNull();
    const openScreen = vi.fn();
    runBotShortcut(openScreen);
    expect(openScreen).toHaveBeenCalledExactlyOnceWith({ screenId: "bots" });
  });

  it("hands the keypress to the sidebar's target once it is registered, and lets go on unmount", () => {
    const openScreen = vi.fn();
    const target = vi.fn((open: Parameters<typeof runBotShortcut>[0]) => open(pinnedBotScreen({ id: "c", name: "Gamma" }, null, [{ id: "chat-1", updatedAt: "2026-12-27T08:00:00Z" }])!));
    const release = setBotShortcut(target);
    runBotShortcut(openScreen);
    expect(target).toHaveBeenCalledOnce();
    expect(openScreen).toHaveBeenCalledExactlyOnceWith({ screenId: "bot-chat", params: { botId: "c", title: "Gamma", chatId: "chat-1" } });

    release();
    openScreen.mockClear();
    runBotShortcut(openScreen);
    expect(target).toHaveBeenCalledOnce();
    expect(openScreen).toHaveBeenCalledExactlyOnceWith({ screenId: "bots" });
  });

  it("keeps a newer target when an older one unmounts later", () => {
    const first = vi.fn();
    const second = vi.fn();
    const releaseFirst = setBotShortcut(first);
    const releaseSecond = setBotShortcut(second);
    releaseFirst();
    runBotShortcut(vi.fn());
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
    releaseSecond();
  });
});
