import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
const callbacks: (() => void)[] = [];
beforeEach(() => {
  callbacks.length = 0;
  vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
  vi.stubGlobal("ResizeObserver", class { constructor(callback: () => void) { callbacks.push(callback); } observe() {} disconnect() {} });
  vi.stubGlobal("MutationObserver", class { constructor(callback: () => void) { callbacks.push(callback); } observe() {} disconnect() {} });
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

function list() {
  const positions = new Map([["bot-chat-a", 380], ["bot-chat-b", 430], ["bot-chat-c", 480]]);
  const listeners = new Map<string, () => void>();
  const node = {
    clientWidth: 320, clientHeight: 200, scrollTop: 0, scrollHeight: 1000,
    isConnected: true, parentElement: null, firstElementChild: {}, loading: false,
    style: { display: "flex", visibility: "visible" },
    getAttribute: () => null,
    getBoundingClientRect: () => ({ top: 0, bottom: 200 }),
    querySelector: () => node.loading ? {} : null,
    querySelectorAll: () => Array.from(positions, ([key, top]) => ({
      getAttribute: () => key,
      getBoundingClientRect: () => ({ top: top - node.scrollTop, bottom: top - node.scrollTop + 40 }),
    })),
    scroll: vi.fn(({ top }: { top: number }) => { node.scrollTop = top; }),
    addEventListener: (type: string, callback: () => void) => { listeners.set(type, callback); },
    removeEventListener: (type: string) => { listeners.delete(type); },
  };
  return { node, positions, listeners, getScrollableNode: () => node };
}

describe("sidebar route scroll anchors", () => {
  it("recovers a scoped anchor when the host reinstalls client modules on Forward", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    const first = await import("../client/web");
    const a = list(), tracking = first.trackSidebarPosition(a, "host/team/context"); a.node.scrollTop = 400; tracking.capture(); tracking.dispose();
    vi.resetModules();
    const next = await import("../client/web"), b = list(); next.trackSidebarPosition(b, "host/team/context").dispose();
    expect(b.node.scrollTop).toBe(400);
    const other = list(); next.trackSidebarPosition(other, "another-host/team/context").dispose(); expect(other.node.scrollTop).toBe(0);
  });
  it("does not save transient clamping while other Bot queries still show skeletons", async () => {
    const { trackSidebarPosition } = await import("../client/web");
    const a = list(), tracking = trackSidebarPosition(a, "scope"); a.node.scrollTop = 400; tracking.capture();
    const b = list(); b.node.loading = true; trackSidebarPosition(b, "scope");
    b.node.scrollTop = 292; b.listeners.get("scroll")?.(); callbacks.forEach(callback => callback());
    expect(b.node.scroll).not.toHaveBeenCalled();
    b.node.loading = false; callbacks.forEach(callback => callback());
    expect(b.node.scrollTop).toBe(400);
  });
  it("restores the same row and inset in a fresh route, even after rows were inserted above it", async () => {
    const { trackSidebarPosition } = await import("../client/web");
    const a = list(), tracking = trackSidebarPosition(a, "host-a/team-a/full-list");
    a.node.scrollTop = 400; tracking.capture();
    const b = list(); for (const [key, y] of b.positions) b.positions.set(key, y + 75);
    const next = trackSidebarPosition(b, "host-a/team-a/full-list");
    expect(b.node.scrollTop).toBe(475); // same row a, 20px above viewport, not blindly 400
    tracking.dispose(); next.dispose(); expect(b.listeners.size).toBe(0);
  });

  it("isolates host, team and filter contexts and ignores scrolls from hidden retained screens", async () => {
    const { trackSidebarPosition } = await import("../client/web");
    const a = list(), tracking = trackSidebarPosition(a, "host-a/team-a/empty-query");
    a.node.scrollTop = 400; tracking.capture(); a.node.style.display = "none";
    a.node.scrollTop = 0; tracking.capture(); tracking.dispose();
    for (const scope of ["host-b/team-a/empty-query", "host-a/team-b/empty-query", "host-a/team-a/search"])
      expect((() => { const b = list(); trackSidebarPosition(b, scope).dispose(); return b.node.scrollTop; })()).toBe(0);
    const restored = list(); trackSidebarPosition(restored, "host-a/team-a/empty-query").dispose();
    expect(restored.node.scrollTop).toBe(400);
  });

  it("waits for the recorded row through content notifications rather than a fixed delay", async () => {
    const { trackSidebarPosition } = await import("../client/web");
    const a = list(), tracking = trackSidebarPosition(a, "scope"); a.node.scrollTop = 400; tracking.capture();
    const b = list(); b.positions.clear(); b.node.loading = true; trackSidebarPosition(b, "scope");
    expect(b.node.scroll).not.toHaveBeenCalled();
    b.positions.set("bot-chat-a", 380); b.node.loading = false;
    callbacks.forEach(callback => callback());
    expect(b.node.scrollTop).toBe(400);
  });

  it("preserves a visible anchor through background title/message reordering", async () => {
    const { trackSidebarPosition } = await import("../client/web");
    const a = list(), tracking = trackSidebarPosition(a, "scope"); a.node.scrollTop = 400; tracking.capture();
    a.positions.set("bot-chat-a", 480); callbacks.forEach(callback => callback());
    expect(a.node.scrollTop).toBe(500);
  });

  it("lets explicit user scrolling supersede a pending restoration", async () => {
    const { trackSidebarPosition } = await import("../client/web");
    const a = list(), tracking = trackSidebarPosition(a, "scope"); a.node.scrollTop = 400; tracking.capture(); a.node.style.display = "none";
    const b = list(); b.node.loading = true; trackSidebarPosition(b, "scope");
    b.node.scrollTop = 200; b.listeners.get("wheel")?.(); b.node.loading = false;
    callbacks.forEach(callback => callback()); expect(b.node.scrollTop).toBe(200);
  });

  it("does not access DOM or storage on React Native platforms", async () => {
    vi.doMock("react-native", () => ({ Platform: { OS: "ios" } }));
    try {
      const { trackSidebarPosition } = await import("../client/web");
      const getScrollableNode = vi.fn(() => { throw new Error("DOM must not be accessed"); });
      const tracking = trackSidebarPosition({ getScrollableNode }, "host/team/context");
      tracking.capture(); tracking.dispose(); expect(getScrollableNode).not.toHaveBeenCalled();
    } finally { vi.doMock("react-native", () => ({ Platform: { OS: "web" } })); }
  });
});

describe("native sidebar scroll positions", () => {
  const layout = (height: number) => ({ nativeEvent: { layout: { height } } }) as never;
  const scroll = (y: number) => ({ nativeEvent: { contentOffset: { y } } }) as never;

  it("restores scroll offset on remount with the same positionKey", async () => {
    const { trackNativeSidebarPosition } = await import("../client/web");
    const aList = { scrollTo: vi.fn() }, a = trackNativeSidebarPosition(() => aList);
    const tracking = a.track("k");
    a.scrollProps.onLayout(layout(200));
    a.scrollProps.onContentSizeChange(320, 1000);
    a.scrollProps.onScroll(scroll(400));
    tracking.dispose();

    const bList = { scrollTo: vi.fn() }, b = trackNativeSidebarPosition(() => bList);
    b.track("k");
    b.scrollProps.onLayout(layout(200));
    b.scrollProps.onContentSizeChange(320, 1000);
    expect(bList.scrollTo).toHaveBeenCalledWith({ y: 400, animated: false });
  });

  it("isolates different positionKeys", async () => {
    const { trackNativeSidebarPosition } = await import("../client/web");
    const aList = { scrollTo: vi.fn() }, a = trackNativeSidebarPosition(() => aList);
    a.track("k");
    a.scrollProps.onLayout(layout(200));
    a.scrollProps.onContentSizeChange(320, 1000);
    a.scrollProps.onScroll(scroll(400));

    const bList = { scrollTo: vi.fn() }, b = trackNativeSidebarPosition(() => bList);
    b.track("other");
    b.scrollProps.onLayout(layout(200));
    b.scrollProps.onContentSizeChange(320, 1000);
    expect(bList.scrollTo).not.toHaveBeenCalled();
  });

  it("waits for content without overwriting pending anchor on clamped scrolls", async () => {
    const { trackNativeSidebarPosition } = await import("../client/web");
    const aList = { scrollTo: vi.fn() }, a = trackNativeSidebarPosition(() => aList);
    a.track("k");
    a.scrollProps.onLayout(layout(200));
    a.scrollProps.onContentSizeChange(320, 1000);
    a.scrollProps.onScroll(scroll(400));

    const bList = { scrollTo: vi.fn() }, b = trackNativeSidebarPosition(() => bList);
    b.track("k");
    b.scrollProps.onLayout(layout(200));
    b.scrollProps.onContentSizeChange(320, 300);
    expect(bList.scrollTo).not.toHaveBeenCalled();
    b.scrollProps.onScroll(scroll(100));
    b.scrollProps.onContentSizeChange(320, 1000);
    expect(bList.scrollTo).toHaveBeenCalledWith({ y: 400, animated: false });
  });

  it("cancels pending restore on user drag", async () => {
    const { trackNativeSidebarPosition } = await import("../client/web");
    const aList = { scrollTo: vi.fn() }, a = trackNativeSidebarPosition(() => aList);
    a.track("k");
    a.scrollProps.onLayout(layout(200));
    a.scrollProps.onContentSizeChange(320, 1000);
    a.scrollProps.onScroll(scroll(400));

    const bList = { scrollTo: vi.fn() }, b = trackNativeSidebarPosition(() => bList);
    b.track("k");
    b.scrollProps.onLayout(layout(200));
    b.scrollProps.onScrollBeginDrag();
    b.scrollProps.onContentSizeChange(320, 1000);
    expect(bList.scrollTo).not.toHaveBeenCalled();
  });

  it("tolerates sub-pixel offsets, clamps a shortened list once loaded, and keeps pending while the ref is null", async () => {
    const { trackNativeSidebarPosition } = await import("../client/web");
    const aList = { scrollTo: vi.fn() }, a = trackNativeSidebarPosition(() => aList);
    const tracking = a.track("sub");
    a.scrollProps.onLayout(layout(200));
    a.scrollProps.onContentSizeChange(320, 1000);
    a.scrollProps.onScroll(scroll(400.33));
    tracking.dispose();

    const bList = { scrollTo: vi.fn() }, b = trackNativeSidebarPosition(() => bList);
    b.track("sub");
    b.scrollProps.onLayout(layout(200));
    b.scrollProps.onContentSizeChange(320, 600);
    expect(bList.scrollTo).toHaveBeenCalledWith({ y: 400, animated: false });

    const s = trackNativeSidebarPosition(() => null);
    s.track("short");
    s.scrollProps.onLayout(layout(200));
    s.scrollProps.onContentSizeChange(320, 1000);
    s.scrollProps.onScroll(scroll(400));

    let cList: { scrollTo: ReturnType<typeof vi.fn<(options: { y: number; animated: boolean }) => void>> } | null = null;
    const c = trackNativeSidebarPosition(() => cList);
    c.track("short");
    c.scrollProps.onLayout(layout(200));
    expect(() => c.scrollProps.onContentSizeChange(320, 1000)).not.toThrow();

    cList = { scrollTo: vi.fn() };
    c.scrollProps.onContentSizeChange(320, 500);
    expect(cList.scrollTo).not.toHaveBeenCalled();
    c.setLoading(false);
    c.scrollProps.onContentSizeChange(320, 501);
    expect(cList.scrollTo).toHaveBeenCalledWith({ y: 301, animated: false });
  });

  it("does not restore a new positionKey from the previous scope's content height", async () => {
    const { trackNativeSidebarPosition } = await import("../client/web");
    const a = trackNativeSidebarPosition(() => null);
    a.track("b");
    a.scrollProps.onLayout(layout(200));
    a.scrollProps.onContentSizeChange(320, 1000);
    a.scrollProps.onScroll(scroll(600));

    const tList = { scrollTo: vi.fn() }, t = trackNativeSidebarPosition(() => tList);
    t.track("a");
    t.scrollProps.onLayout(layout(200));
    t.scrollProps.onContentSizeChange(320, 1000);
    t.track("b");
    expect(tList.scrollTo).not.toHaveBeenCalled();
    t.scrollProps.onContentSizeChange(320, 1000);
    expect(tList.scrollTo).toHaveBeenCalledWith({ y: 600, animated: false });
  });
});
