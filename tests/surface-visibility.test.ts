import { afterEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ OS: "web" }));
vi.mock("react-native", () => ({ Platform: platform }));

function element(overrides: Record<string, unknown> = {}) {
  return { clientWidth: 800, clientHeight: 600, isConnected: true, parentElement: null, getAttribute: (_name: string): string | null => null, style: { display: "flex", visibility: "visible" }, ...overrides };
}

afterEach(() => { platform.OS = "web"; vi.unstubAllGlobals(); vi.resetModules(); });

describe("retained screen visibility", () => {
  it("hides retained screens when an ancestor is hidden, without relying on viewport position", async () => {
    vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
    const { surfaceIsVisible } = await import("../client/web");
    const parent = element();
    const root = element({ parentElement: parent, getBoundingClientRect: () => ({ top: -2000, left: 0 }) });
    expect(surfaceIsVisible(root)).toBe(true);
    parent.style.display = "none";
    expect(surfaceIsVisible(root)).toBe(false);
    parent.style.display = "flex";
    parent.style.visibility = "hidden";
    expect(surfaceIsVisible(root)).toBe(false);
    parent.style.visibility = "visible";
    parent.getAttribute = (name) => name === "aria-hidden" ? "true" : null;
    expect(surfaceIsVisible(root)).toBe(false);
  });

  it("detects explicitly hidden ancestors and ignores disconnected nodes", async () => {
    vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
    const { surfaceIsExplicitlyHidden } = await import("../client/web");
    const parent = element();
    const root = element({ parentElement: parent });
    expect(surfaceIsExplicitlyHidden(root)).toBe(false);
    parent.style.display = "none";
    expect(surfaceIsExplicitlyHidden(root)).toBe(true);
    parent.style.display = "flex";
    parent.style.visibility = "collapse";
    expect(surfaceIsExplicitlyHidden(root)).toBe(true);
    parent.style.visibility = "visible";
    parent.getAttribute = (name) => (name === "aria-hidden" ? "true" : null);
    expect(surfaceIsExplicitlyHidden(root)).toBe(true);
    parent.getAttribute = (name) => (name === "hidden" ? "" : null);
    expect(surfaceIsExplicitlyHidden(root)).toBe(true);
    parent.getAttribute = () => null;
    expect(surfaceIsExplicitlyHidden(root)).toBe(false);
    expect(surfaceIsExplicitlyHidden(null)).toBe(false);
    expect(surfaceIsExplicitlyHidden(element({ isConnected: false }))).toBe(false);
  });

  it("does not report explicitly hidden nodes off the web", async () => {
    platform.OS = "ios";
    vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
    const { surfaceIsExplicitlyHidden } = await import("../client/web");
    expect(surfaceIsExplicitlyHidden(element({ style: { display: "none", visibility: "hidden" } }))).toBe(false);
  });

  it("requires a connected root with actual layout dimensions", async () => {
    vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
    const { surfaceIsVisible } = await import("../client/web");
    expect(surfaceIsVisible(null)).toBe(false);
    expect(surfaceIsVisible(element({ clientWidth: 0 }))).toBe(false);
    expect(surfaceIsVisible(element({ clientHeight: 0 }))).toBe(false);
    expect(surfaceIsVisible(element({ isConnected: false }))).toBe(false);
    expect(surfaceIsVisible(element())).toBe(true);
  });

  it("observes root resize and ancestor visibility attributes and disposes both subscriptions", async () => {
    const resized: unknown[] = [], mutated: unknown[] = [];
    const disconnectResize = vi.fn(), disconnectMutation = vi.fn();
    let resizeCallback: (() => void) | undefined, mutationCallback: (() => void) | undefined;
    vi.stubGlobal("ResizeObserver", class { constructor(callback: () => void) { resizeCallback = callback; } observe(node: unknown) { resized.push(node); } disconnect = disconnectResize; });
    vi.stubGlobal("MutationObserver", class { constructor(callback: () => void) { mutationCallback = callback; } observe(node: unknown, options: unknown) { mutated.push([node, options]); } disconnect = disconnectMutation; });
    const { observeSurfaceVisibility } = await import("../client/web");
    const parent = element(), root = element({ parentElement: parent }), changed = vi.fn();
    const stop = observeSurfaceVisibility(root, changed);
    expect(resized).toEqual([root]);
    expect(mutated).toEqual([root, parent].map((node) => [node, { attributes: true, attributeFilter: ["style", "class", "hidden", "aria-hidden"] }]));
    resizeCallback?.(); mutationCallback?.();
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
    expect(disconnectResize).toHaveBeenCalledOnce();
    expect(disconnectMutation).toHaveBeenCalledOnce();
  });
});
