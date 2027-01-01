import { describe, expect, it } from "vitest";
import { defineStrings, tr } from "../client/i18n";
import { chatStrings } from "../client/i18n/chat";
import { dashboardStrings } from "../client/i18n/dashboard";
import { libraryStrings } from "../client/i18n/library";
import { navStrings } from "../client/i18n/nav";
import { panelStrings } from "../client/i18n/panel";
import { surfaceStrings } from "../client/i18n/surface";
import { teamStrings } from "../client/i18n/teams";

const strings = defineStrings({
  resources: {
    en: { greet: "Hi {{name}}", chats_one: "{{count}} chat", chats_other: "{{count}} chats", nested: { deep: "Deep" } },
    "zh-CN": { greet: "你好 {{name}}", chats_other: "{{count}} 个聊天", nested: { deep: "深" } },
  },
});

describe("plugin strings without Paseo's runtime", () => {
  it("falls back to English with interpolation, plurals and nested keys", () => {
    expect(tr(strings, "greet", { name: "Ada" })).toBe("Hi Ada");
    expect(tr(strings, "chats", { count: 1 })).toBe("1 chat");
    expect(tr(strings, "chats", { count: 3 })).toBe("3 chats");
    expect(tr(strings, "nested.deep")).toBe("Deep");
    expect(tr(navStrings, "commands.openBots")).toBe("Open Bots");
  });

  it.each([
    ["nav", navStrings],
    ["teams", teamStrings],
    ["surface", surfaceStrings],
    ["library", libraryStrings],
    ["chat", chatStrings],
    ["dashboard", dashboardStrings],
    ["panel", panelStrings],
  ] as const)("ships English, Simplified Chinese, Korean and Spanish in %s", (_, messages) => {
    // defineTranslations validates translation keys and placeholders when each module loads.
    expect(Object.keys(messages.resources)).toEqual(["en", "zh-CN", "ko", "es"]);
  });
});
