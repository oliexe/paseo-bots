import { afterEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ OS: "web" }));
vi.mock("react-native", () => ({ Platform: platform }));
afterEach(() => { platform.OS = "web"; vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });

describe("web chat list measurements", () => {
  it("uses the browser's measured end instead of React Native Web's scrollTo replacement", async () => {
    const { scrollWebListToEnd } = await import("../client/web");
    const node = { scrollHeight: 950, firstElementChild: {}, scroll: vi.fn(), scrollTo: vi.fn() };
    const list = { getScrollableNode: () => node };
    scrollWebListToEnd(list);
    node.scrollHeight = 1800;
    scrollWebListToEnd(list, true);
    expect(node.scroll.mock.calls).toEqual([[{ top: 950, behavior: "instant" }], [{ top: 1800, behavior: "smooth" }]]);
    expect(node.scrollTo).not.toHaveBeenCalled();
    expect(() => scrollWebListToEnd(null)).not.toThrow();
    expect(() => scrollWebListToEnd({ getScrollableNode: () => null })).not.toThrow();
  });

  it("observes both the viewport and content so late footer layout can reach the bottom", async () => {
    const observed: unknown[] = [];
    const disconnect = vi.fn();
    let resize!: () => void;
    vi.stubGlobal("ResizeObserver", class { constructor(callback: () => void) { resize = callback; } observe(node: unknown) { observed.push(node); } disconnect = disconnect; });
    const { watchWebListSize } = await import("../client/web");
    const content = {}, node = { firstElementChild: content };
    const changed = vi.fn();
    const stop = watchWebListSize({ getScrollableNode: () => node }, changed);
    expect(observed).toEqual([node, content]);
    expect(changed).toHaveBeenCalledOnce();
    resize();
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
    resize();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("coalesces resize callbacks into one per animation frame and cancels the pending frame on dispose", async () => {
    const observed: unknown[] = [];
    const disconnect = vi.fn();
    let resize!: () => void;
    let nextId = 1;
    const queue = new Map<number, () => void>();
    const cancelAnimationFrame = vi.fn((id: number) => { queue.delete(id); });
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: () => void) => { const id = nextId++; queue.set(id, callback); return id; }));
    vi.stubGlobal("cancelAnimationFrame", cancelAnimationFrame);
    vi.stubGlobal("ResizeObserver", class { constructor(callback: () => void) { resize = callback; } observe(node: unknown) { observed.push(node); } disconnect = disconnect; });
    const { watchWebListSize } = await import("../client/web");
    const content = {}, node = { firstElementChild: content };
    const changed = vi.fn();
    const stop = watchWebListSize({ getScrollableNode: () => node }, changed);
    expect(observed).toEqual([node, content]);
    expect(changed).toHaveBeenCalledOnce();

    resize();
    resize();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(queue.size).toBe(1);
    const [pending] = [...queue.entries()];
    queue.delete(pending![0]);
    pending![1]();
    expect(changed).toHaveBeenCalledTimes(2);

    resize();
    expect(queue.size).toBe(1);
    stop();
    expect(cancelAnimationFrame).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("still aligns once when ResizeObserver is unavailable", async () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { watchWebListSize } = await import("../client/web");
    const changed = vi.fn();
    const stop = watchWebListSize({ getScrollableNode: () => ({}) }, changed);
    expect(changed).toHaveBeenCalledOnce();
    expect(stop).not.toThrow();
  });

  it("does not inspect a list or install observers on native platforms", async () => {
    platform.OS = "ios";
    const observer = vi.fn();
    vi.stubGlobal("ResizeObserver", observer);
    const { scrollWebListToEnd, watchWebListSize } = await import("../client/web");
    const list = { getScrollableNode: vi.fn(() => { throw new Error("native ref has no DOM node"); }) };
    const changed = vi.fn();
    scrollWebListToEnd(list);
    watchWebListSize(list, changed)();
    expect(list.getScrollableNode).not.toHaveBeenCalled();
    expect(observer).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("settleWebListAtEnd", () => {
  it("waits for stable layout frames while tracking late height growth before settling", async () => {
    vi.useFakeTimers();
    const rafQueue = new Map<number, () => void>();
    let nextId = 1;
    let resize!: () => void;
    const disconnect = vi.fn();
    vi.stubGlobal("requestAnimationFrame", vi.fn((cb: () => void) => { const id = nextId++; rafQueue.set(id, cb); return id; }));
    vi.stubGlobal("cancelAnimationFrame", vi.fn((id: number) => { rafQueue.delete(id); }));
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { resize = cb; } observe = vi.fn(); disconnect = disconnect; });

    const { settleWebListAtEnd } = await import("../client/web");
    const node = { scrollHeight: 900, clientHeight: 500, firstElementChild: {}, scroll: vi.fn() };
    const onSettled = vi.fn();
    settleWebListAtEnd({ getScrollableNode: () => node }, onSettled, { frames: 2, maxWaitMs: 200 });

    // Immediate pre-paint scroll before rAF ticks.
    expect(node.scroll).toHaveBeenCalledWith({ top: 900, behavior: "instant" });
    expect(onSettled).not.toHaveBeenCalled();

    // Frame 1: unchanged (stableFrames -> 1)
    rafQueue.get(1)!();
    rafQueue.delete(1);
    expect(onSettled).not.toHaveBeenCalled();

    // Late ResizeObserver growth resets stability and immediately scrolls to the new bottom.
    node.scrollHeight = 1400;
    resize();
    expect(node.scroll).toHaveBeenLastCalledWith({ top: 1400, behavior: "instant" });

    // Frame 2: height matches 1400 (stableFrames -> 1)
    rafQueue.get(2)!();
    rafQueue.delete(2);
    expect(onSettled).not.toHaveBeenCalled();

    // Frame 3: height still 1400 (stableFrames -> 2 => settles & disconnects)
    rafQueue.get(3)!();
    rafQueue.delete(3);
    expect(onSettled).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(node.scroll).toHaveBeenLastCalledWith({ top: 1400, behavior: "instant" });
  });

  it("forces settlement after maxWaitMs when content keeps growing or remains unmeasured", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = disconnect; });

    const { settleWebListAtEnd } = await import("../client/web");
    const node = { scrollHeight: 0, clientHeight: 0, firstElementChild: {}, scroll: vi.fn() };
    const onSettled = vi.fn();
    settleWebListAtEnd({ getScrollableNode: () => node }, onSettled, { frames: 2, maxWaitMs: 200 });

    await vi.advanceTimersByTimeAsync(199);
    expect(onSettled).not.toHaveBeenCalled();
    node.scrollHeight = 1200;
    await vi.advanceTimersByTimeAsync(1);
    expect(onSettled).toHaveBeenCalledOnce();
    expect(node.scroll).toHaveBeenLastCalledWith({ top: 1200, behavior: "instant" });
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("stops waiting cleanly when disposed before settle", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 7));
    vi.stubGlobal("cancelAnimationFrame", cancel);
    vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); disconnect = disconnect; });

    const { settleWebListAtEnd } = await import("../client/web");
    const node = { scrollHeight: 800, clientHeight: 400, firstElementChild: {}, scroll: vi.fn() };
    const onSettled = vi.fn();
    const stop = settleWebListAtEnd({ getScrollableNode: () => node }, onSettled, { maxWaitMs: 200 });
    stop();

    await vi.advanceTimersByTimeAsync(300);
    expect(cancel).toHaveBeenCalledWith(7);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it("settles immediately on native platforms, missing nodes, or missing rAF", async () => {
    const { settleWebListAtEnd } = await import("../client/web");
    const done = vi.fn();
    vi.stubGlobal("requestAnimationFrame", undefined);
    settleWebListAtEnd({ getScrollableNode: () => ({ scrollHeight: 500, firstElementChild: {}, scroll: vi.fn() }) }, done);
    settleWebListAtEnd(null, done);
    settleWebListAtEnd({ getScrollableNode: () => null }, done);
    platform.OS = "ios";
    const { settleWebListAtEnd: nativeSettle } = await import("../client/web");
    nativeSettle({ getScrollableNode: vi.fn() }, done);
    expect(done).toHaveBeenCalledTimes(4);
  });
});
