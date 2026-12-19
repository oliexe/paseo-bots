import { describe, expect, it } from "vitest";
import { fitColumns, isStacked, STACKED_BELOW } from "../shared/layout";

describe("isStacked", () => {
  it("stacks on Paseo's compact layout at any width", () => {
    expect(isStacked(true, 0)).toBe(true);
    expect(isStacked(true, 1200)).toBe(true);
  });

  it("stacks a surface too narrow for columns, like a foldable or portrait tablet beside Paseo's sidebar", () => {
    expect(isStacked(false, 525)).toBe(true);
    expect(isStacked(false, STACKED_BELOW - 1)).toBe(true);
  });

  it("keeps columns once there is room, and before the width is known", () => {
    expect(isStacked(false, STACKED_BELOW)).toBe(false);
    expect(isStacked(false, 910)).toBe(false);
    expect(isStacked(false, 0)).toBe(false);
  });
});

describe("fitColumns", () => {
  it("keeps the chat its minimum width when the settings panel opens", () => {
    const { list, panel } = fitColumns(910, 320, 320);
    expect(910 - list - (panel ?? 0)).toBeGreaterThanOrEqual(240);
  });

  it("handles a collapsed bot sidebar while preserving chat and panel minimums", () => {
    expect(fitColumns(1200, null, null)).toEqual({ list: null, panel: null });
    expect(fitColumns(910, null, 320)).toEqual({ list: null, panel: 320 });
    expect(fitColumns(660, null, 320)).toEqual({ list: null, panel: 260 });
    expect(fitColumns(500, null, 320)).toEqual({ list: null, panel: 240 });
  });
});
