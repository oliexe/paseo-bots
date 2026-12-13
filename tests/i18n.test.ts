import { describe, expect, it } from "vitest";
import { defineStrings, tr } from "../client/i18n";
import { navStrings } from "../client/i18n/nav";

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

  it("ships the same placeholders in every translation", () => {
    // defineTranslations validates keys and placeholders when the module loads; reaching here means they match.
    expect(Object.keys(navStrings.resources)).toEqual(["en", "zh-CN"]);
  });
});
