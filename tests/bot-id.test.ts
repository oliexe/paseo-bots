import { describe, expect, it } from "vitest";
import { botSlug, newBotId } from "../shared/bot";

const ID = /^[a-z0-9-]+$/;

describe("bot ids", () => {
  it("makes readable ids from names", () => {
    expect(newBotId("Designer")).toMatch(/^bot-designer-[a-z0-9]{4}$/);
    expect(newBotId("Chief of Staff")).toMatch(/^bot-chief-of-staff-[a-z0-9]{4}$/);
    expect(newBotId("Café Brûlé")).toMatch(/^bot-cafe-brule-[a-z0-9]{4}$/);
  });

  it("keeps slugs short, readable and within the relay's id characters", () => {
    expect(botSlug("A very long bot name that keeps going on")).toBe("a-very-long-bot-name");
    expect(botSlug("Supercalifragilisticexpialidocious")).toBe("supercalifragilisticexpi");
    expect(botSlug("  --Ops!! Bot__ ")).toBe("ops-bot");
    expect(botSlug("Bot Builder")).toBe("builder");
    for (const name of ["Ops/QA", "🙂 Joy", "x".repeat(200), "R2-D2"]) expect(newBotId(name)).toMatch(ID);
  });

  it("falls back to the time-based id when nothing readable is left", () => {
    for (const name of [undefined, "", "New bot", "디자이너", "设计师", "🙂", "Bot"]) {
      expect(botSlug(name)).toBe("");
      expect(newBotId(name)).toMatch(/^bot-[a-z0-9]{9,}$/);
    }
  });

  it("skips ids that are already taken", () => {
    const first = newBotId("Scout");
    const taken = new Set([first]);
    for (let i = 0; i < 50; i++) expect(taken.has(newBotId("Scout", taken))).toBe(false);
  });
});
