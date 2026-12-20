import { describe, expect, it } from "vitest";
import { fitColumns, isStacked, resolveSidebarDragEnd, sidebarMaxWidth, STACKED_BELOW } from "../shared/layout";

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

  it("handles the 56pt mini rail while preserving chat and panel minimums", () => {
    expect(fitColumns(1200, "rail", null)).toEqual({ list: 56, panel: null });
    expect(fitColumns(750, "rail", null)).toEqual({ list: 56, panel: null });
    expect(fitColumns(1200, "rail", 320)).toEqual({ list: 56, panel: 320 });
    expect(fitColumns(720, "rail", 320)).toEqual({ list: 56, panel: 264 });
    expect(fitColumns(600, "rail", 320)).toEqual({ list: 56, panel: 240 });
  });
});

describe("resolveSidebarDragEnd", () => {
  it("ignores quick taps and micro-jitter below 6px", () => {
    expect(resolveSidebarDragEnd({ wasCollapsed: false, startWidth: 280, dx: 0, maxWidth: 500 })).toBeNull();
    expect(resolveSidebarDragEnd({ wasCollapsed: false, startWidth: 280, dx: -5, maxWidth: 500 })).toBeNull();
    expect(resolveSidebarDragEnd({ wasCollapsed: true, startWidth: 56, dx: 5, maxWidth: 500 })).toBeNull();
  });

  it("resizes expanded sidebar and clamps within [200, maxWidth]", () => {
    expect(resolveSidebarDragEnd({ wasCollapsed: false, startWidth: 280, dx: 40, maxWidth: 500 })).toEqual({ collapsed: false, width: 320 });
    expect(resolveSidebarDragEnd({ wasCollapsed: false, startWidth: 280, dx: -120, maxWidth: 500 })).toEqual({ collapsed: false, width: 200 });
    expect(resolveSidebarDragEnd({ wasCollapsed: false, startWidth: 280, dx: 400, maxWidth: 420 })).toEqual({ collapsed: false, width: 420 });
  });

  it("snaps expanded sidebar to rail below 136px", () => {
    expect(resolveSidebarDragEnd({ wasCollapsed: false, startWidth: 200, dx: -65, maxWidth: 500 })).toEqual({ collapsed: true });
    expect(resolveSidebarDragEnd({ wasCollapsed: false, startWidth: 200, dx: -64, maxWidth: 500 })).toEqual({ collapsed: false, width: 200 });
  });

  it("snaps collapsed rail back open at or above 116px", () => {
    expect(resolveSidebarDragEnd({ wasCollapsed: true, startWidth: 56, dx: 59, maxWidth: 500 })).toEqual({ collapsed: true });
    expect(resolveSidebarDragEnd({ wasCollapsed: true, startWidth: 56, dx: 60, maxWidth: 500 })).toEqual({ collapsed: false, width: 200 });
    expect(resolveSidebarDragEnd({ wasCollapsed: true, startWidth: 56, dx: 244, maxWidth: 500 })).toEqual({ collapsed: false, width: 300 });
    expect(resolveSidebarDragEnd({ wasCollapsed: true, startWidth: 56, dx: 600, maxWidth: 420 })).toEqual({ collapsed: false, width: 420 });
  });

  it("computes max expanded width while reserving center and optional panel minimums", () => {
    expect(sidebarMaxWidth(1600, null)).toBe(600);
    expect(sidebarMaxWidth(750, null)).toBe(350);
    expect(sidebarMaxWidth(900, 320)).toBe(260);
    expect(sidebarMaxWidth(600, 320)).toBe(200);
  });
});
