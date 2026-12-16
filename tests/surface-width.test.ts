import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let mockOs = "web";
vi.mock("react-native", () => ({ Platform: { get OS() { return mockOs; } } }));

beforeEach(() => {
  mockOs = "web";
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("surface width cache", () => {
  it("returns 0 before any measurement and reuses the width for the same positive viewport", async () => {
    const { readCachedSurfaceWidth, rememberSurfaceWidth } = await import("../client/surface-width");
    expect(readCachedSurfaceWidth(1600)).toBe(0);

    rememberSurfaceWidth(1280, 1600);
    expect(readCachedSurfaceWidth(1600)).toBe(1280);
  });

  it("invalidates the cached width when the viewport width changes", async () => {
    const { readCachedSurfaceWidth, rememberSurfaceWidth } = await import("../client/surface-width");
    rememberSurfaceWidth(1280, 1600);
    expect(readCachedSurfaceWidth(390)).toBe(0);
  });

  it("refuses to cache or hit when viewport width is null, zero, negative, or non-finite", async () => {
    const { readCachedSurfaceWidth, rememberSurfaceWidth } = await import("../client/surface-width");
    for (const badViewport of [null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      rememberSurfaceWidth(960, badViewport);
      expect(readCachedSurfaceWidth(badViewport)).toBe(0);
    }

    rememberSurfaceWidth(1280, 1600);
    for (const badViewport of [null, 0, -1, Number.NaN]) {
      expect(readCachedSurfaceWidth(badViewport)).toBe(0);
    }
    expect(readCachedSurfaceWidth(1600)).toBe(1280);
  });

  it("ignores non-positive or non-finite surface widths without clearing the stored width", async () => {
    const { readCachedSurfaceWidth, rememberSurfaceWidth } = await import("../client/surface-width");
    rememberSurfaceWidth(1280, 1600);
    for (const invalidWidth of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      rememberSurfaceWidth(invalidWidth, 1600);
    }
    expect(readCachedSurfaceWidth(1600)).toBe(1280);
  });
});

describe("webViewportWidth", () => {
  it("reads window.innerWidth on web when positive, returning null otherwise or off web", async () => {
    vi.stubGlobal("window", { innerWidth: 1440 });
    let mod = await import("../client/web");
    expect(mod.webViewportWidth()).toBe(1440);

    vi.stubGlobal("window", { innerWidth: 0 });
    expect(mod.webViewportWidth()).toBeNull();

    vi.stubGlobal("window", undefined);
    expect(mod.webViewportWidth()).toBeNull();

    mockOs = "ios";
    vi.resetModules();
    vi.stubGlobal("window", { innerWidth: 1440 });
    mod = await import("../client/web");
    expect(mod.webViewportWidth()).toBeNull();
  });
});
