import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SidebarBotDragState, SidebarChatDragState } from "../client/web";

let mockOs = "web";
vi.mock("react-native", () => ({ Platform: { get OS() { return mockOs; } } }));

type Listener = (event: unknown) => void;

function createHarness(rowIds = ["c1", "c2", "c3"], options?: { scrollHeight?: number; clientHeight?: number }) {
  const winListeners = new Map<string, Set<Listener>>();
  const groupListeners = new Map<string, Set<Listener>>();
  const bodyStyle: Record<string, string | undefined> = { cursor: "auto", userSelect: "text" };

  vi.stubGlobal("document", { body: { appendChild: vi.fn(), style: bodyStyle } });
  vi.stubGlobal("window", {
    addEventListener: (type: string, cb: Listener) => {
      let set = winListeners.get(type);
      if (!set) { set = new Set(); winListeners.set(type, set); }
      set.add(cb);
    },
    removeEventListener: (type: string, cb: Listener) => {
      winListeners.get(type)?.delete(cb);
    },
  });

  const rows = rowIds.map((id, index) => {
    const style: Record<string, string | undefined> = {};
    const top = index * 40;
    const row = {
      style,
      getAttribute: (name: string) => (name === "data-testid" ? `bot-chat-${id}` : null),
      getBoundingClientRect: () => ({ top, bottom: top + 38 }),
      closest: (selector: string) => (selector === '[data-testid^="bot-chat-"]' ? row : null),
    };
    const kebabTarget = {
      closest: (selector: string) => {
        if (selector === '[data-testid="chat-row-kebab"]') return {};
        if (selector === '[data-testid^="bot-chat-"]') return row;
        return null;
      },
    };
    return { id, row, style, kebabTarget };
  });

  const groupNode = {
    clientWidth: 300,
    contains: (node: unknown) => rows.some((entry) => entry.row === node),
    querySelectorAll: (selector: string) => (selector === '[data-testid^="bot-chat-"]' ? rows.map((entry) => entry.row) : []),
    addEventListener: (type: string, cb: Listener) => {
      let set = groupListeners.get(type);
      if (!set) { set = new Set(); groupListeners.set(type, set); }
      set.add(cb);
    },
    removeEventListener: (type: string, cb: Listener) => {
      groupListeners.get(type)?.delete(cb);
    },
  };

  const scrollNode = {
    scrollTop: 0,
    scrollHeight: options?.scrollHeight ?? 400,
    clientHeight: options?.clientHeight ?? 200,
    getBoundingClientRect: () => ({ top: 0, bottom: options?.clientHeight ?? 200 }),
    scroll: vi.fn(({ top }: { top: number }) => { scrollNode.scrollTop = top; }),
  };
  const scrollList = { getScrollableNode: () => scrollNode };

  const emitGroup = (type: string, event: unknown) => {
    for (const cb of [...(groupListeners.get(type) ?? [])]) cb(event);
  };
  const emitWindow = (type: string, event: unknown) => {
    for (const cb of [...(winListeners.get(type) ?? [])]) cb(event);
  };

  return { rows, groupNode, scrollNode, scrollList, bodyStyle, winListeners, groupListeners, emitGroup, emitWindow };
}

beforeEach(() => {
  mockOs = "web";
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.useRealTimers();
});

describe("listenForSidebarChatReorder", () => {
  it("never starts a drag when the pointer moves with no button held (a missed pointerup)", async () => {
    const harness = createHarness();
    const { listenForSidebarChatReorder } = await import("../client/web");
    const states: SidebarChatDragState[] = [];
    const onDrop = vi.fn();

    const dispose = listenForSidebarChatReorder(harness.groupNode, harness.scrollList, {
      enabled: true,
      onStateChange: (state) => states.push(state),
      onDrop,
    });

    harness.emitGroup("pointerdown", { button: 0, pointerId: 3, clientX: 40, clientY: 15, target: harness.rows[0]!.row });
    harness.emitWindow("pointermove", { pointerId: 3, buttons: 0, clientX: 90, clientY: 105, preventDefault: vi.fn() });
    harness.emitWindow("pointermove", { pointerId: 3, clientX: 90, clientY: 105, preventDefault: vi.fn() });
    harness.emitWindow("pointerup", { pointerId: 3, clientX: 40, clientY: 105 });

    expect(states).toEqual([]);
    expect(onDrop).not.toHaveBeenCalled();
    for (const entry of harness.rows) expect(entry.style).toEqual({});
    dispose();
  });

  it("ignores movements smaller than 5px and leaves row styles untouched", async () => {
    const harness = createHarness();
    const { listenForSidebarChatReorder } = await import("../client/web");
    const states: SidebarChatDragState[] = [];
    const onDrop = vi.fn();

    const dispose = listenForSidebarChatReorder(harness.groupNode, harness.scrollList, {
      enabled: true,
      onStateChange: (state) => states.push(state),
      onDrop,
    });

    harness.emitGroup("pointerdown", { button: 0, pointerId: 1, clientX: 40, clientY: 18, target: harness.rows[0]!.row });
    harness.emitWindow("pointermove", { pointerId: 1, clientX: 42, clientY: 21 });
    harness.emitWindow("pointerup", { pointerId: 1, clientX: 42, clientY: 21 });

    const clickEvent = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    harness.emitWindow("click", clickEvent);

    expect(states).toEqual([]);
    expect(onDrop).not.toHaveBeenCalled();
    expect(clickEvent.preventDefault).not.toHaveBeenCalled();
    expect(harness.bodyStyle.cursor).toBe("auto");
    for (const entry of harness.rows) expect(entry.style).toEqual({});
    dispose();
  });

  it("lifts the dragged row, reflows siblings smoothly, clamps to group bounds, and restores styles before onDrop", async () => {
    vi.useFakeTimers();
    const harness = createHarness(["c1", "c2", "c3", "c4"]);
    const { listenForSidebarChatReorder } = await import("../client/web");
    const states: SidebarChatDragState[] = [];
    let stylesCleanAtDrop = false;
    const onDrop = vi.fn(() => {
      stylesCleanAtDrop = harness.rows.every(
        (entry) =>
          entry.style.transform === "" &&
          entry.style.transition === "" &&
          entry.style.opacity === "" &&
          entry.style.zIndex === "" &&
          entry.style.boxShadow === "" &&
          entry.style.pointerEvents === "" &&
          entry.style.willChange === "",
      );
    });

    const dispose = listenForSidebarChatReorder(harness.groupNode, harness.scrollList, {
      enabled: true,
      onStateChange: (state) => states.push(state),
      onDrop,
    });

    // Row midpoints: c1=19, c2=59, c3=99, c4=139. Grab c1 at y=15 (maxDy = 158 - 38 = 120).
    harness.emitGroup("pointerdown", { button: 0, pointerId: 7, clientX: 40, clientY: 15, target: harness.rows[0]!.row });
    // Drag down past c2 & c3 midpoints (dy = +90 -> dragCenter = 109 >= c3.mid=99, < c4.mid=139 => targetIndex 2)
    harness.emitWindow("pointermove", { pointerId: 7, clientX: 90, clientY: 105, preventDefault: vi.fn() });

    expect(harness.bodyStyle.cursor).toBe("grabbing");
    expect(harness.bodyStyle.userSelect).toBe("none");
    expect(harness.rows[0]!.style.transform).toBe("translate3d(0px, 90px, 0px) scale(1.02)");
    expect(harness.rows[0]!.style.opacity).toBe("0.92");
    expect(harness.rows[0]!.style.zIndex).toBe("1000");
    expect(harness.rows[0]!.style.boxShadow).toBeTruthy();
    expect(harness.rows[0]!.style.pointerEvents).toBe("none");

    // c2 & c3 slide up by -40px; c4 stays unshifted (targetIndex=2)
    expect(harness.rows[1]!.style.transform).toBe("translate3d(0px, -40px, 0px)");
    expect(harness.rows[1]!.style.pointerEvents).toBe("none");
    expect(harness.rows[1]!.style.transition).toContain("transform");
    expect(harness.rows[2]!.style.transform).toBe("translate3d(0px, -40px, 0px)");
    expect(harness.rows[3]!.style.transform).toBe("");

    // Over-drag way below the group: dy clamps to last.bottom - first.bottom (120)
    harness.emitWindow("pointermove", { pointerId: 7, clientX: 90, clientY: 500, preventDefault: vi.fn() });
    expect(harness.rows[0]!.style.transform).toBe("translate3d(0px, 120px, 0px) scale(1.02)");
    expect(harness.rows[3]!.style.transform).toBe("translate3d(0px, -40px, 0px)");

    // Drop back at y=105 (targetIndex = 2)
    harness.emitWindow("pointerup", { pointerId: 7, clientX: 40, clientY: 105 });

    expect(states).toEqual([{ draggedChatId: "c1" }, { draggedChatId: null }]);
    expect(onDrop).toHaveBeenCalledWith("c1", 2);
    expect(stylesCleanAtDrop).toBe(true);
    expect(harness.bodyStyle.cursor).toBe("auto");
    expect(harness.bodyStyle.userSelect).toBe("text");

    const droppedClick = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    harness.emitWindow("click", droppedClick);
    expect(droppedClick.preventDefault).toHaveBeenCalledTimes(1);
    expect(droppedClick.stopPropagation).toHaveBeenCalledTimes(1);

    const laterClick = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    harness.emitWindow("click", laterClick);
    expect(laterClick.preventDefault).not.toHaveBeenCalled();

    dispose();
  });

  it("reflows siblings down when dragging upward, clamps at top, and accounts for scrollDelta", async () => {
    const harness = createHarness(["c1", "c2", "c3", "c4"], { scrollHeight: 500, clientHeight: 200 });
    const { listenForSidebarChatReorder } = await import("../client/web");
    const onDrop = vi.fn();

    const dispose = listenForSidebarChatReorder(harness.groupNode, harness.scrollList, {
      enabled: true,
      onStateChange: vi.fn(),
      onDrop,
    });

    // Drag c3 (top=80, mid=99) upward past group top
    harness.scrollNode.scrollTop = 40;
    harness.emitGroup("pointerdown", { button: 0, pointerId: 2, clientX: 40, clientY: 95, target: harness.rows[2]!.row });
    harness.emitWindow("pointermove", { pointerId: 2, clientX: 40, clientY: 30, preventDefault: vi.fn() });
    // dy = -65 -> dragCenter = 34 <= c2.mid(59) and > c1.mid(19) => targetIndex = 1
    expect(harness.rows[1]!.style.transform).toBe("translate3d(0px, 40px, 0px)");
    expect(harness.rows[0]!.style.transform).toBe("");

    // Scroll up by 30 (scrollDelta = -30) -> rawDy = (-65) + (-30) = -95 -> clamped to minDy = -80
    harness.scrollNode.scrollTop = 10;
    harness.emitWindow("pointermove", { pointerId: 2, clientX: 40, clientY: 30, preventDefault: vi.fn() });
    expect(harness.rows[2]!.style.transform).toBe("translate3d(0px, -80px, 0px) scale(1.02)");
    expect(harness.rows[0]!.style.transform).toBe("translate3d(0px, 40px, 0px)");
    expect(harness.rows[1]!.style.transform).toBe("translate3d(0px, 40px, 0px)");

    harness.emitWindow("pointerup", { pointerId: 2, clientX: 40, clientY: 30 });
    expect(onDrop).toHaveBeenCalledWith("c3", 0);
    dispose();
  });

  it("ignores right-click, touch input and kebab button presses", async () => {
    const harness = createHarness();
    const { listenForSidebarChatReorder } = await import("../client/web");
    const states: SidebarChatDragState[] = [];
    const onDrop = vi.fn();

    const dispose = listenForSidebarChatReorder(harness.groupNode, harness.scrollList, {
      enabled: true,
      onStateChange: (state) => states.push(state),
      onDrop,
    });

    for (const event of [
      { button: 2, pointerId: 1, clientX: 20, clientY: 10, target: harness.rows[0]!.row },
      { button: 0, pointerType: "touch", pointerId: 2, clientX: 20, clientY: 10, target: harness.rows[0]!.row },
      { button: 0, pointerId: 3, clientX: 20, clientY: 10, target: harness.rows[0]!.kebabTarget },
    ]) {
      harness.emitGroup("pointerdown", event);
      harness.emitWindow("pointermove", { pointerId: event.pointerId, clientX: 20, clientY: 120 });
      harness.emitWindow("pointerup", { pointerId: event.pointerId, clientX: 20, clientY: 120 });
    }

    expect(states).toEqual([]);
    expect(onDrop).not.toHaveBeenCalled();
    dispose();
  });

  it("cancels active drag cleanly on Escape, pointercancel, blur, or dispose", async () => {
    const harness = createHarness();
    const { listenForSidebarChatReorder } = await import("../client/web");
    const states: SidebarChatDragState[] = [];
    const onDrop = vi.fn();

    const dispose = listenForSidebarChatReorder(harness.groupNode, harness.scrollList, {
      enabled: true,
      onStateChange: (state) => states.push(state),
      onDrop,
    });

    // Escape
    harness.emitGroup("pointerdown", { button: 0, pointerId: 1, clientX: 20, clientY: 10, target: harness.rows[0]!.row });
    harness.emitWindow("pointermove", { pointerId: 1, clientX: 20, clientY: 120 });
    const esc = { key: "Escape", preventDefault: vi.fn() };
    harness.emitWindow("keydown", esc);
    harness.emitWindow("pointerup", { pointerId: 1, clientX: 20, clientY: 120 });
    expect(esc.preventDefault).toHaveBeenCalledTimes(1);
    expect(harness.rows[0]!.style.transform).toBe("");
    expect(harness.bodyStyle.cursor).toBe("auto");

    // pointercancel
    harness.emitGroup("pointerdown", { button: 0, pointerId: 2, clientX: 20, clientY: 10, target: harness.rows[0]!.row });
    harness.emitWindow("pointermove", { pointerId: 2, clientX: 20, clientY: 120 });
    harness.emitWindow("pointercancel", { pointerId: 2 });
    expect(harness.rows[1]!.style.transform).toBe("");
    expect(harness.bodyStyle.cursor).toBe("auto");

    // blur
    harness.emitGroup("pointerdown", { button: 0, pointerId: 3, clientX: 20, clientY: 10, target: harness.rows[0]!.row });
    harness.emitWindow("pointermove", { pointerId: 3, clientX: 20, clientY: 120 });
    harness.emitWindow("blur", {});
    expect(harness.rows[0]!.style.boxShadow).toBe("");

    // dispose mid-drag
    harness.emitGroup("pointerdown", { button: 0, pointerId: 4, clientX: 20, clientY: 10, target: harness.rows[0]!.row });
    harness.emitWindow("pointermove", { pointerId: 4, clientX: 20, clientY: 120 });
    dispose();

    expect(onDrop).not.toHaveBeenCalled();
    expect(states.at(-1)).toEqual({ draggedChatId: null });
    expect(harness.rows.every((entry) => entry.style.transform === "" && entry.style.pointerEvents === "")).toBe(true);
    expect(harness.groupListeners.get("pointerdown")?.size ?? 0).toBe(0);
    expect(harness.winListeners.get("pointermove")?.size ?? 0).toBe(0);
  });

  it("is a no-op when disabled, fewer than two rows, or running natively", async () => {
    const single = createHarness(["only"]);
    const { listenForSidebarChatReorder } = await import("../client/web");
    const onDrop = vi.fn();

    const stopDisabled = listenForSidebarChatReorder(single.groupNode, single.scrollList, {
      enabled: false,
      onStateChange: vi.fn(),
      onDrop,
    });
    expect(single.groupListeners.size).toBe(0);
    stopDisabled();

    const stopSingle = listenForSidebarChatReorder(single.groupNode, single.scrollList, {
      enabled: true,
      onStateChange: vi.fn(),
      onDrop,
    });
    single.emitGroup("pointerdown", { button: 0, pointerId: 1, clientX: 20, clientY: 10, target: single.rows[0]!.row });
    expect(single.winListeners.size).toBe(0);
    stopSingle();

    mockOs = "ios";
    vi.resetModules();
    const nativeHarness = createHarness();
    const nativeMod = await import("../client/web");
    const stopNative = nativeMod.listenForSidebarChatReorder(nativeHarness.groupNode, nativeHarness.scrollList, {
      enabled: true,
      onStateChange: vi.fn(),
      onDrop,
    });
    expect(nativeHarness.groupListeners.size).toBe(0);
    stopNative();
  });
});

function createVariableBotHarness(groupsSpec: Array<{ id: string; top: number; bottom: number }>) {
  const winListeners = new Map<string, Set<Listener>>();
  const listListeners = new Map<string, Set<Listener>>();
  const bodyStyle: Record<string, string | undefined> = { cursor: "auto", userSelect: "text" };

  vi.stubGlobal("document", { body: { appendChild: vi.fn(), style: bodyStyle } });
  vi.stubGlobal("window", {
    addEventListener: (type: string, cb: Listener) => {
      let set = winListeners.get(type);
      if (!set) { set = new Set(); winListeners.set(type, set); }
      set.add(cb);
    },
    removeEventListener: (type: string, cb: Listener) => {
      winListeners.get(type)?.delete(cb);
    },
  });

  const prefix = "bot-group-";
  const selector = `[data-testid^="${prefix}"]`;

  const items = groupsSpec.map(({ id, top, bottom }) => {
    const style: Record<string, string | undefined> = {};
    const groupEl = {
      style,
      getAttribute: (name: string) => (name === "data-testid" ? `${prefix}${id}` : null),
      getBoundingClientRect: () => ({ top, bottom }),
      closest: (sel: string) => (sel === selector ? groupEl : null),
    };
    const handleTarget = {
      closest: (sel: string) => {
        if (sel === '[data-testid^="bot-row-"]' || sel === selector) return groupEl;
        return null;
      },
    };
    const actionsTarget = {
      closest: (sel: string) => {
        if (sel === '[data-testid="bot-row-actions"]') return {};
        if (sel === '[data-testid^="bot-row-"]' || sel === selector) return groupEl;
        return null;
      },
    };
    const chatChildTarget = {
      closest: (sel: string) => (sel === selector ? groupEl : null),
    };
    return { id, groupEl, style, handleTarget, actionsTarget, chatChildTarget };
  });

  const scrollableNode = {
    scrollTop: 0,
    scrollHeight: 800,
    clientHeight: 600,
    contains: (node: unknown) => items.some((entry) => entry.groupEl === node),
    querySelectorAll: (sel: string) => (sel === selector ? items.map((entry) => entry.groupEl) : []),
    getBoundingClientRect: () => ({ top: 0, bottom: 600 }),
    scroll: vi.fn(({ top }: { top: number }) => { scrollableNode.scrollTop = top; }),
    addEventListener: (type: string, cb: Listener) => {
      let set = listListeners.get(type);
      if (!set) { set = new Set(); listListeners.set(type, set); }
      set.add(cb);
    },
    removeEventListener: (type: string, cb: Listener) => {
      listListeners.get(type)?.delete(cb);
    },
  };
  const scrollList = { getScrollableNode: () => scrollableNode };

  const emitList = (type: string, event: unknown) => {
    for (const cb of [...(listListeners.get(type) ?? [])]) cb(event);
  };
  const emitWindow = (type: string, event: unknown) => {
    for (const cb of [...(winListeners.get(type) ?? [])]) cb(event);
  };

  return { items, scrollList, bodyStyle, emitList, emitWindow };
}

describe("listenForSidebarBotReorder", () => {
  it("reorders variable-height BotGroups down and up using leading-edge thresholds without overlap", async () => {
    vi.useFakeTimers();
    const harness = createVariableBotHarness([
      { id: "b0", top: 0, bottom: 320 },
      { id: "b1", top: 320, bottom: 400 },
      { id: "b2", top: 400, bottom: 480 },
    ]);
    const { listenForSidebarBotReorder } = await import("../client/web");
    const states: SidebarBotDragState[] = [];
    const onDrop = vi.fn();

    const dispose = listenForSidebarBotReorder(harness.scrollList, {
      enabled: true,
      dragSurfaceBackground: "#1e1e1e",
      getPartition: () => "unpinned",
      onStateChange: (state) => states.push(state),
      onDrop,
    });

    // Grab tall b0 (0..320) by its header at y=16, drag down 130px: b0.bottom=450 >= b2.mid(440) => targetIndex=2
    harness.emitList("pointerdown", { button: 0, pointerId: 1, clientX: 40, clientY: 16, target: harness.items[0]!.handleTarget });
    harness.emitWindow("pointermove", { pointerId: 1, clientX: 40, clientY: 146, preventDefault: vi.fn() });

    expect(harness.items[0]!.style.backgroundColor).toBe("#1e1e1e");
    expect(harness.items[0]!.style.borderRadius).toBe("8px");
    expect(harness.items[1]!.style.transform).toBe("translate3d(0px, -320px, 0px)");
    expect(harness.items[2]!.style.transform).toBe("translate3d(0px, -320px, 0px)");

    harness.emitWindow("pointerup", { pointerId: 1, clientX: 40, clientY: 146 });
    expect(states).toEqual([{ draggedBotId: "b0" }, { draggedBotId: null }]);
    expect(onDrop).toHaveBeenCalledWith("b0", 2);
    expect(harness.items[0]!.style.backgroundColor).toBe("");

    // Now drag short b2 (400..480) upward past tall b0 (0..320, mid=160) -> dy = -260 => b2.top = 140 <= 160
    onDrop.mockReset();
    harness.emitList("pointerdown", { button: 0, pointerId: 2, clientX: 40, clientY: 416, target: harness.items[2]!.handleTarget });
    harness.emitWindow("pointermove", { pointerId: 2, clientX: 40, clientY: 156, preventDefault: vi.fn() });
    expect(harness.items[0]!.style.transform).toBe("translate3d(0px, 80px, 0px)");
    expect(harness.items[1]!.style.transform).toBe("translate3d(0px, 80px, 0px)");

    harness.emitWindow("pointerup", { pointerId: 2, clientX: 40, clientY: 156 });
    expect(onDrop).toHaveBeenCalledWith("b2", 0);
    dispose();
  });

  it("ignores action buttons, inner ChatRows, non-draggable leads, and clamps partitions", async () => {
    const harness = createVariableBotHarness([
      { id: "lead", top: 0, bottom: 80 },
      { id: "m1", top: 80, bottom: 160 },
      { id: "m2", top: 160, bottom: 240 },
    ]);
    const { listenForSidebarBotReorder } = await import("../client/web");
    const onDrop = vi.fn();

    const dispose = listenForSidebarBotReorder(harness.scrollList, {
      enabled: true,
      getPartition: (id) => (id === "lead" ? null : "member"),
      onStateChange: vi.fn(),
      onDrop,
    });

    // Actions (+ / kebab), inner chat rows, and lead header do not drag
    for (const target of [harness.items[1]!.actionsTarget, harness.items[1]!.chatChildTarget, harness.items[0]!.handleTarget]) {
      harness.emitList("pointerdown", { button: 0, pointerId: 5, clientX: 40, clientY: 96, target });
      harness.emitWindow("pointermove", { pointerId: 5, clientX: 40, clientY: 200 });
      harness.emitWindow("pointerup", { pointerId: 5, clientX: 40, clientY: 200 });
    }
    expect(onDrop).not.toHaveBeenCalled();

    // Dragging m2 way up past lead clamps at m1 (index 1), never crossing index 0
    harness.emitList("pointerdown", { button: 0, pointerId: 6, clientX: 40, clientY: 176, target: harness.items[2]!.handleTarget });
    harness.emitWindow("pointermove", { pointerId: 6, clientX: 40, clientY: -100, preventDefault: vi.fn() });
    expect(harness.items[2]!.style.transform).toBe("translate3d(0px, -80px, 0px) scale(1.01)");
    expect(harness.items[0]!.style.transform).toBeUndefined();
    expect(harness.items[1]!.style.transform).toBe("translate3d(0px, 80px, 0px)");
    harness.emitWindow("pointerup", { pointerId: 6, clientX: 40, clientY: -100 });
    expect(onDrop).toHaveBeenCalledWith("m2", 1);
    dispose();
  });
});

describe("listenForSidebarChatReorder (hoisted pinned row height)", () => {
  it("reorders two-line hoisted pinned rows down and up and clamps to section bounds", async () => {
    vi.useFakeTimers();
    const harness = createHarness(["p1", "p2", "p3"], { scrollHeight: 400, clientHeight: 300 });
    // Adjust rows to simulate two-line hoisted pinned rows: height 56px, gap 2px (span 58px)
    harness.rows.forEach((entry, index) => {
      const top = index * 58;
      entry.row.getBoundingClientRect = () => ({ top, bottom: top + 56 });
    });
    const { listenForSidebarChatReorder } = await import("../client/web");
    const states: SidebarChatDragState[] = [];
    const onDrop = vi.fn();

    const dispose = listenForSidebarChatReorder(harness.groupNode, harness.scrollList, {
      enabled: true,
      onStateChange: (state) => states.push(state),
      onDrop,
    });

    // Midpoints: p1=28, p2=86, p3=144. Drag p1 down by +65px -> dragCenter=93 >= p2.mid(86), < p3.mid(144) => index 1
    harness.emitGroup("pointerdown", { button: 0, pointerId: 11, clientX: 40, clientY: 20, target: harness.rows[0]!.row });
    harness.emitWindow("pointermove", { pointerId: 11, clientX: 40, clientY: 85, preventDefault: vi.fn() });
    expect(harness.rows[1]!.style.transform).toBe("translate3d(0px, -58px, 0px)");
    expect(harness.rows[2]!.style.transform).toBe("");

    // Over-drag below section clamps at last.bottom - first.bottom = 172 - 56 = 116
    harness.emitWindow("pointermove", { pointerId: 11, clientX: 40, clientY: 400, preventDefault: vi.fn() });
    expect(harness.rows[0]!.style.transform).toBe("translate3d(0px, 116px, 0px) scale(1.02)");
    harness.emitWindow("pointerup", { pointerId: 11, clientX: 40, clientY: 400 });
    expect(onDrop).toHaveBeenCalledWith("p1", 2);

    // Drag p3 upward past p1 with over-drag clamp (-116px)
    onDrop.mockReset();
    harness.emitGroup("pointerdown", { button: 0, pointerId: 12, clientX: 40, clientY: 140, target: harness.rows[2]!.row });
    harness.emitWindow("pointermove", { pointerId: 12, clientX: 40, clientY: -200, preventDefault: vi.fn() });
    expect(harness.rows[2]!.style.transform).toBe("translate3d(0px, -116px, 0px) scale(1.02)");
    expect(harness.rows[0]!.style.transform).toBe("translate3d(0px, 58px, 0px)");
    expect(harness.rows[1]!.style.transform).toBe("translate3d(0px, 58px, 0px)");
    harness.emitWindow("pointerup", { pointerId: 12, clientX: 40, clientY: -200 });
    expect(onDrop).toHaveBeenCalledWith("p3", 0);
    expect(states).toEqual([
      { draggedChatId: "p1" },
      { draggedChatId: null },
      { draggedChatId: "p3" },
      { draggedChatId: null },
    ]);
    dispose();
  });
});
