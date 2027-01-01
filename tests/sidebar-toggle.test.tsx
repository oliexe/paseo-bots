import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BOT_LIST_UI, type Bot } from "../shared/bot";
import { DeviceStore } from "../client/device-store";

const mockState = vi.hoisted(() => ({
  platformOS: "web" as "web" | "android",
  chatsByBot: {} as Record<string, Array<Record<string, unknown>>>,
  useBotChatsCalls: [] as Array<unknown>,
  menuOpen: vi.fn(),
  openLibrary: vi.fn(),
  chatReorderCalls: [] as Array<{
    groupRef: unknown;
    scrollList: unknown;
    options: {
      enabled: boolean;
      onStateChange(state: { draggedChatId: string | null }): void;
      onDrop(chatId: string, targetIndex: number): void;
    };
  }>,
}));

vi.mock("@getpaseo/plugin/client/ui", () => ({
  Icon: "Icon",
  ScrollView: "ScrollView",
}));
vi.mock("../client/Avatar", () => ({
  Avatar: "Avatar",
}));
vi.mock("../client/data", () => ({
  useBotHost: () => ({ key: "local", label: "Local", online: true, isLocal: true, api: {} }),
  useBotChats: (_host: unknown, bot: string | { id: string }) => {
    mockState.useBotChatsCalls.push(bot);
    const botId = typeof bot === "string" ? bot : bot.id;
    return {
      data: mockState.chatsByBot[botId] ?? [],
      isLoading: false,
    };
  },
}));
vi.mock("../client/navigation", () => ({
  useOpenLibrary: () => mockState.openLibrary,
}));
vi.mock("../client/panel/controls", () => ({
  SearchField: "SearchField",
}));
vi.mock("../client/Splash", () => ({
  Splash: "Splash",
}));
vi.mock("@tanstack/react-query", () => ({
  useIsFetching: () => 0,
  useQueries: ({ queries }: { queries: { queryKey: string[] }[] }) =>
    queries.map(({ queryKey }) => ({ data: mockState.chatsByBot[queryKey[3]!] ?? [] })),
}));
vi.mock("../client/web", () => ({
  ensureStyle: vi.fn(),
  listenForSidebarBotReorder: () => () => {},
  listenForSidebarChatReorder: (
    groupRef: unknown,
    scrollList: unknown,
    options: {
      enabled: boolean;
      onStateChange(state: { draggedChatId: string | null }): void;
      onDrop(chatId: string, targetIndex: number): void;
    },
  ) => {
    mockState.chatReorderCalls.push({ groupRef, scrollList, options });
    return () => {};
  },
  trackSidebarPosition: () => ({ capture: () => {}, dispose: () => {} }),
}));
vi.mock("../client/ui/Menu", () => ({
  useMenu: () => ({ provided: true, open: mockState.menuOpen, close: vi.fn() }),
  measureAnchor: async () => ({ x: 0, y: 100, width: 44, height: 44 }),
  contextMenuProps: () => ({}),
}));
vi.mock("react-native", async () => {
  const React = await import("react");
  const Pressable = ({ children, style, ...rest }: Record<string, unknown>) =>
    React.createElement("Pressable", { ...rest, style: typeof style === "function" ? style({ pressed: false }) : style }, typeof children === "function" ? children({ pressed: false }) : (children as React.ReactNode));
  return {
    Alert: { alert: vi.fn() },
    Animated: {
      Value: class {
        constructor(public v: number) {}
        setValue(next: number) { this.v = next; }
        interpolate() { return "0deg"; }
      },
      View: "View",
      loop: () => ({ start: vi.fn(), stop: vi.fn() }),
      timing: () => ({ start: (cb?: () => void) => cb?.(), stop: vi.fn() }),
      spring: () => ({ start: (cb?: () => void) => cb?.(), stop: vi.fn() }),
    },
    Dimensions: { get: () => ({ width: 750, height: 900 }) },
    Easing: { cubic: (t: number) => t, in: (fn: unknown) => fn, out: (fn: unknown) => fn },
    PanResponder: { create: (config: Record<string, unknown>) => ({ panHandlers: config }) },
    Platform: {
      get OS() { return mockState.platformOS; },
      select: (map: Record<string, unknown>) => map[mockState.platformOS] ?? map.default,
    },
    Pressable,
    Text: "Text",
    View: "View",
  };
});

import { BotRail } from "../client/BotRail";
import { BotSidebar } from "../client/BotSidebar";
import { ResizeHandle } from "../client/ui/Columns";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = {
  surface0: "#181B1A",
  surface1: "#1E2120",
  surface2: "#272A29",
  foreground: "#fafafa",
  foregroundMuted: "#A1A5A4",
  border: "#333",
  accent: "#20744A",
} as never;

const localHost = { id: "local", label: "Local" };

function makeBot(id: string, name: string, title = ""): Bot {
  return {
    id,
    name,
    title,
    description: "",
    soul: "",
    provider: "claude",
    model: null,
    cwd: null,
    hostId: null,
    archived: false,
    pinned: false,
    avatar: { seed: id, palette: null, shape: "rounded", style: "pixel", imageUrl: null },
  } as unknown as Bot;
}

function makeChat(id: string, title: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title,
    status: "idle",
    createdAt: "2026-12-19T00:00:00.000Z",
    updatedAt: "2026-12-19T00:00:00.000Z",
    pendingPermissions: [],
    requiresAttention: false,
    ...overrides,
  };
}

beforeEach(() => {
  mockState.platformOS = "web";
  mockState.chatsByBot = {};
  mockState.useBotChatsCalls = [];
  mockState.menuOpen.mockReset();
  mockState.openLibrary.mockReset();
  mockState.chatReorderCalls = [];
});

describe("BotRail", () => {
  it("renders ChevronsRight expand button and calls onExpand", () => {
    const onExpand = vi.fn();
    let root!: ReactTestRenderer;
    act(() => {
      root = create(
        <BotRail
          colors={colors}
          bots={[makeBot("a", "Atlas")]}
          openTab={null}
          selection={null}
          ui={DEFAULT_BOT_LIST_UI}
          localHost={localHost}
          touch={false}
          bottomInset={0}
          onExpand={onExpand}
          onSelect={vi.fn()}
          onNewBot={vi.fn()}
          onTeamMap={vi.fn()}
          onBotMenu={vi.fn()}
        />,
      );
    });
    const expandBtn = root.root.findByProps({ testID: "bots-rail-expand" }).findByType("Pressable" as never);
    expect(expandBtn.props.accessibilityLabel).toBe("Show bots sidebar");
    expect(expandBtn.props.accessibilityState).toEqual({ expanded: false });
    expect(expandBtn.findByType("Icon" as never).props.name).toBe("ChevronsRight");
    act(() => expandBtn.props.onPress());
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("shows urgent status badges, pin badge for pinned-only bots, and opens bot chat menu", async () => {
    const bots = [
      makeBot("b-input", "Mina", "Design Review"),
      makeBot("b-fail", "Pulse"),
      makeBot("b-run", "Atlas"),
      makeBot("b-wait", "Nova"),
      makeBot("b-attn", "Iris"),
      makeBot("b-pin", "Sage"),
      makeBot("b-idle", "Echo"),
    ];
    mockState.chatsByBot = {
      "b-input": [makeChat("c1", "Approve state", { pendingPermissions: [{}] })],
      "b-fail": [makeChat("c2", "Build failed", { status: "error" })],
      "b-run": [
        makeChat("c3", "Draft notes", { status: "running" }),
        makeChat("c4", "Pinned checklist"),
      ],
      "b-wait": [makeChat("c5", "Waiting task", { waitingOn: 1 })],
      "b-attn": [makeChat("c6", "Ready review", { requiresAttention: true })],
      "b-pin": [makeChat("c7", "Pinned docs")],
      "b-idle": [makeChat("c8", "Done chat")],
    };
    const ui = {
      ...DEFAULT_BOT_LIST_UI,
      pinnedChats: [
        { botId: "b-run", chatId: "c4" },
        { botId: "b-pin", chatId: "c7" },
      ],
    };
    const onSelect = vi.fn();
    let root!: ReactTestRenderer;
    act(() => {
      root = create(
        <BotRail
          colors={colors}
          bots={bots}
          openTab={null}
          selection={{ botId: "b-run", chatId: "c3" }}
          ui={ui}
          localHost={localHost}
          touch={false}
          bottomInset={0}
          onExpand={vi.fn()}
          onSelect={onSelect}
          onNewBot={vi.fn()}
          onTeamMap={vi.fn()}
          onBotMenu={vi.fn()}
        />,
      );
    });

    expect(root.root.findByProps({ testID: "rail-bot-b-input" }).props.accessibilityLabel).toBe("Mina · Needs input");
    expect(root.root.findByProps({ testID: "rail-bot-b-fail" }).props.accessibilityLabel).toBe("Pulse · Failed");
    expect(root.root.findByProps({ testID: "rail-bot-b-run" }).props.accessibilityLabel).toBe("Atlas · Working");
    expect(root.root.findByProps({ testID: "rail-bot-b-wait" }).props.accessibilityLabel).toBe("Nova · Waiting");
    expect(root.root.findByProps({ testID: "rail-bot-b-attn" }).props.accessibilityLabel).toBe("Iris · Ready to review");
    expect(root.root.findByProps({ testID: "rail-bot-b-pin" }).props.accessibilityLabel).toBe("Sage · Pinned");
    expect(root.root.findByProps({ testID: "rail-bot-b-pin" }).findByType("Icon" as never).props.name).toBe("Pin");
    expect(root.root.findByProps({ testID: "rail-bot-b-idle" }).props.accessibilityLabel).toBe("Echo");

    await act(async () => {
      root.root.findByProps({ testID: "rail-bot-b-run" }).props.onPress();
      await Promise.resolve();
    });
    expect(mockState.menuOpen).toHaveBeenCalledTimes(1);
    const spec = mockState.menuOpen.mock.calls[0]![0];
    expect(spec.title).toBe("Atlas");
    expect(spec.entries[0]).toMatchObject({ kind: "header", label: "Atlas" });
    expect(spec.entries[1]).toMatchObject({ label: "New chat", icon: "Plus" });
    expect(spec.entries[2]).toEqual({ kind: "separator" });
    expect(spec.entries[3]).toMatchObject({ label: "Pinned checklist", trailing: "Pinned", selected: false });
    expect(spec.entries[4]).toMatchObject({ label: "Draft notes", selected: true });

    spec.entries[1].onSelect();
    expect(onSelect).toHaveBeenCalledWith({ botId: "b-run", chatId: null });
    spec.entries[3].onSelect();
    expect(onSelect).toHaveBeenCalledWith({ botId: "b-run", chatId: "c4" });
    spec.entries[4].onSelect();
    expect(onSelect).toHaveBeenCalledWith({ botId: "b-run", chatId: "c3" });
  });

  it("invokes New bot, Team map, and Skills & Tools footer callbacks", () => {
    const onNewBot = vi.fn();
    const onTeamMap = vi.fn();
    let root!: ReactTestRenderer;
    act(() => {
      root = create(
        <BotRail
          colors={colors}
          bots={[]}
          openTab={null}
          selection={null}
          ui={DEFAULT_BOT_LIST_UI}
          localHost={localHost}
          touch={false}
          bottomInset={0}
          onExpand={vi.fn()}
          onSelect={vi.fn()}
          onNewBot={onNewBot}
          onTeamMap={onTeamMap}
          onBotMenu={vi.fn()}
        />,
      );
    });
    act(() => root.root.findByProps({ accessibilityLabel: "New bot" }).props.onPress());
    act(() => root.root.findByProps({ accessibilityLabel: "Team map" }).props.onPress());
    act(() => root.root.findByProps({ accessibilityLabel: "Skills & Tools" }).props.onPress());
    expect(onNewBot).toHaveBeenCalledTimes(1);
    expect(onTeamMap).toHaveBeenCalledTimes(1);
    expect(mockState.openLibrary).toHaveBeenCalledTimes(1);
  });

  it("passes the full Bot object to useBotChats and opens bot actions on long press", async () => {
    const bot = { ...makeBot("custom-cwd", "Kuma"), cwd: "/work/custom", chatWorkspace: "visible" as const };
    const onBotMenu = vi.fn();
    let root!: ReactTestRenderer;
    act(() => {
      root = create(
        <BotRail
          colors={colors}
          bots={[bot]}
          openTab={null}
          selection={null}
          ui={DEFAULT_BOT_LIST_UI}
          localHost={localHost}
          touch
          bottomInset={0}
          onExpand={vi.fn()}
          onSelect={vi.fn()}
          onNewBot={vi.fn()}
          onTeamMap={vi.fn()}
          onBotMenu={onBotMenu}
        />,
      );
    });
    expect(mockState.useBotChatsCalls).toContain(bot);
    await act(async () => {
      root.root.findByProps({ testID: "rail-bot-custom-cwd" }).props.onLongPress();
      await Promise.resolve();
    });
    expect(onBotMenu).toHaveBeenCalledWith(bot, { x: 0, y: 100, width: 44, height: 44 }, "context");
  });
});

describe("BotSidebar collapse button", () => {
  const baseProps = {
    colors,
    bots: [makeBot("a", "Atlas")],
    openTab: null,
    hiddenArchivedCount: 0,
    selection: null,
    ui: DEFAULT_BOT_LIST_UI,
    localHost,
    touch: false,
    bottomInset: 0,
    onToggle: vi.fn(),
    onTogglePinnedSection: vi.fn(),
    onShowArchived: vi.fn(),
    onSelect: vi.fn(),
    onNewBot: vi.fn(),
    onBotMenu: vi.fn(),
    onChatMenu: vi.fn(),
    onReorderChats: vi.fn(),
    onDisplayMenu: vi.fn(),
    onEditTeam: vi.fn(),
    onTeamMap: vi.fn(),
  };

  it("finds matching chats and pins without changing saved collapse state", () => {
    mockState.chatsByBot.a = [
      { id: "one", title: "Flight plans" }, { id: "two", title: "Travel" },
      { id: "three", title: "Plans for flight" }, { id: "four", title: "Dinner" },
    ];
    const ui = { ...DEFAULT_BOT_LIST_UI, collapsed: ["a"], pinnedCollapsed: true,
      pinnedChats: ["three", "four"].map((chatId) => ({ botId: "a", chatId })) };
    let root!: ReactTestRenderer;
    act(() => { root = create(<BotSidebar {...baseProps} ui={ui} />); });
    const search = (value: string) => act(() => root.root.findByType("SearchField" as never).props.onChangeText(value));
    const rows = () => root.root.findAll((node) => typeof node.type === "string" && node.props.testID?.startsWith("bot-chat-")).map((node) => node.props.testID);
    expect(rows()).toEqual([]);
    search("PLANS flight");
    expect(rows()).toEqual(["bot-chat-three", "bot-chat-one"]);
    search("Atlas");
    expect(rows()).toEqual(["bot-chat-three", "bot-chat-four"]);
    search("");
    expect(rows()).toEqual([]);
    expect(baseProps.onToggle).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("renders ChevronsLeft button when onCollapse is provided", () => {
    const onCollapse = vi.fn();
    let root!: ReactTestRenderer;
    act(() => {
      root = create(<BotSidebar {...baseProps} onCollapse={onCollapse} />);
    });
    const btn = root.root.findByProps({ testID: "bots-sidebar-collapse" });
    expect(btn.props.accessibilityLabel).toBe("Hide bots sidebar");
    expect(btn.props.accessibilityState).toEqual({ expanded: true });
    expect(btn.findByType("Icon" as never).props.name).toBe("ChevronsLeft");
    act(() => btn.props.onPress());
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it("omits collapse button on compact/mobile stacked layouts", () => {
    let root!: ReactTestRenderer;
    act(() => {
      root = create(<BotSidebar {...baseProps} />);
    });
    expect(root.root.findAllByProps({ testID: "bots-sidebar-collapse" })).toHaveLength(0);
  });

  it("reorders pinned chats via drag and passes rendered siblings to menu regardless of chatSort", async () => {
    mockState.chatsByBot.a = [
      makeChat("p1", "Pin One"),
      makeChat("p3", "Pin Three"),
    ];
    mockState.chatsByBot.b = [
      makeChat("p2", "Pin Two"),
    ];
    const onReorderPinnedChats = vi.fn();
    const onChatMenu = vi.fn();
    const ui = {
      ...DEFAULT_BOT_LIST_UI,
      chatSort: "activity" as const,
      collapsed: ["a", "b"],
      pinnedChats: [
        { botId: "other-tab", chatId: "o1" },
        { botId: "a", chatId: "p1" },
        { botId: "a", chatId: "ghost" },
        { botId: "b", chatId: "p2" },
        { botId: "a", chatId: "p3" },
      ],
    };
    let root!: ReactTestRenderer;
    act(() => {
      root = create(
        <BotSidebar
          {...baseProps}
          bots={[makeBot("a", "Atlas"), makeBot("b", "Beacon")]}
          ui={ui}
          onChatMenu={onChatMenu}
          onReorderPinnedChats={onReorderPinnedChats}
        />,
      );
    });

    expect(mockState.chatReorderCalls).toHaveLength(1);
    const call = mockState.chatReorderCalls[0]!;
    expect(call.options.enabled).toBe(true);

    act(() => {
      call.options.onStateChange({ draggedChatId: "p1" });
      call.options.onStateChange({ draggedChatId: null });
      call.options.onDrop("p1", 2);
    });
    expect(onReorderPinnedChats).toHaveBeenCalledWith("p1", 2, ["p1", "p2", "p3"]);

    // Verify pinned drag suppresses hover actions on BotRow underneath
    const botRow = root.root.findByProps({ testID: "bot-row-a" });
    act(() => {
      call.options.onStateChange({ draggedChatId: "p1" });
    });
    act(() => {
      botRow.props.onPointerEnter();
    });
    const actionWrappers = botRow
      .findByProps({ testID: "bot-row-actions" })
      .children.filter((child) => typeof child !== "string");
    expect(actionWrappers.length).toBeGreaterThan(0);
    for (const wrapper of actionWrappers) {
      expect(wrapper.props.pointerEvents).toBe("none");
    }
    act(() => {
      call.options.onStateChange({ draggedChatId: null });
    });

    const pinRow = root.root.findByProps({ testID: "bot-chat-p1" });
    const pressable = pinRow.findByType("Pressable" as never);
    await act(async () => {
      pressable.props.onContextMenu?.({ preventDefault: vi.fn(), stopPropagation: vi.fn() });
    });
    // Also verify context menu triggers via Kebab button when hovered
    act(() => {
      pinRow.props.onPointerEnter();
    });
    const kebab = pinRow.findByProps({ testID: "chat-row-kebab" }).findByType("Pressable" as never);
    await act(async () => {
      kebab.props.onPress();
    });
    expect(onChatMenu).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a" }),
      expect.objectContaining({ id: "p1" }),
      expect.any(Object),
      "kebab",
      { siblings: ["p1", "p2", "p3"], pinned: true },
    );

    // Search disables pinned drag reordering
    act(() => {
      root.root.findByType("SearchField" as never).props.onChangeText("Pin");
    });
    expect(mockState.chatReorderCalls).toHaveLength(1);

    act(() => root.unmount());
  });

  it("keeps full rendered pinned siblings beyond SIDEBAR_GROUP_LIMIT while collapsed", async () => {
    mockState.chatsByBot.a = Array.from({ length: 22 }, (_, i) => makeChat(`p${i}`, `Pin ${i}`));
    const onReorderPinnedChats = vi.fn();
    const onChatMenu = vi.fn();
    const allIds = mockState.chatsByBot.a.map((chat) => String(chat.id));
    const ui = {
      ...DEFAULT_BOT_LIST_UI,
      chatSort: "activity" as const,
      collapsed: ["a"],
      pinnedChats: allIds.map((chatId) => ({ botId: "a", chatId })),
    };
    let root!: ReactTestRenderer;
    act(() => {
      root = create(
        <BotSidebar
          {...baseProps}
          ui={ui}
          onChatMenu={onChatMenu}
          onReorderPinnedChats={onReorderPinnedChats}
        />,
      );
    });

    expect(mockState.chatReorderCalls).toHaveLength(1);
    const call = mockState.chatReorderCalls[0]!;
    act(() => {
      call.options.onStateChange({ draggedChatId: "p0" });
      call.options.onStateChange({ draggedChatId: null });
      call.options.onDrop("p0", 19);
    });
    expect(onReorderPinnedChats).toHaveBeenCalledWith("p0", 19, allIds);

    const row19 = root.root.findByProps({ testID: "bot-chat-p19" });
    act(() => {
      row19.props.onPointerEnter();
    });
    const kebab = row19.findByProps({ testID: "chat-row-kebab" }).findByType("Pressable" as never);
    await act(async () => {
      kebab.props.onPress();
    });
    expect(onChatMenu).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a" }),
      expect.objectContaining({ id: "p19" }),
      expect.any(Object),
      "kebab",
      { siblings: allIds, pinned: true },
    );
    act(() => root.unmount());
  });

  it("disables pinned chat drag reordering when pinned section is collapsed", () => {
    mockState.chatsByBot.a = [makeChat("p1", "Pin One"), makeChat("p2", "Pin Two")];
    const ui = {
      ...DEFAULT_BOT_LIST_UI,
      chatSort: "activity" as const,
      collapsed: ["a"],
      pinnedCollapsed: true,
      pinnedChats: [
        { botId: "a", chatId: "p1" },
        { botId: "a", chatId: "p2" },
      ],
    };
    let root!: ReactTestRenderer;
    act(() => {
      root = create(
        <BotSidebar
          {...baseProps}
          ui={ui}
          onReorderPinnedChats={vi.fn()}
        />,
      );
    });
    expect(mockState.chatReorderCalls).toHaveLength(0);
    act(() => root.unmount());
  });
});

describe("ResizeHandle touch pill", () => {
  it("renders drag-only pill handle on native Android/touch layouts and supports anchorLeft", () => {
    mockState.platformOS = "android";
    let root!: ReactTestRenderer;
    act(() => {
      root = create(
        <ResizeHandle side="right" anchorLeft={280} width={280} touch colors={colors} onResize={vi.fn()} onCommit={vi.fn()} />,
      );
    });
    const pill = root.root.findByProps({ testID: "bots-resize-pill" });
    expect(pill.props.style).toMatchObject({ left: 276 });
    expect(pill.props.onStartShouldSetPanResponder()).toBe(false);
    expect(pill.props.onMoveShouldSetPanResponder({}, { dx: 3, dy: 0 })).toBe(false);
    expect(pill.props.onMoveShouldSetPanResponder({}, { dx: 8, dy: 2 })).toBe(true);
    expect(pill.props.onMoveShouldSetPanResponder({}, { dx: 8, dy: 12 })).toBe(false);
  });

  it("positions desktop web handle with anchorLeft and cleans up pointer listeners on unmount", () => {
    mockState.platformOS = "web";
    const addEventListener = vi.fn();
    const removeEventListener = vi.fn();
    const g = globalThis as unknown as {
      addEventListener?: typeof addEventListener;
      removeEventListener?: typeof removeEventListener;
    };
    const prevAdd = g.addEventListener;
    const prevRemove = g.removeEventListener;
    g.addEventListener = addEventListener;
    g.removeEventListener = removeEventListener;
    try {
      let root!: ReactTestRenderer;
      act(() => {
        root = create(
          <ResizeHandle
            testID="bots-resize-handle"
            side="right"
            anchorLeft={320}
            width={320}
            colors={colors}
            onResize={vi.fn()}
          />,
        );
      });
      const handle = root.root.findByProps({ testID: "bots-resize-handle" }).findByType("View" as never);
      expect(handle.props.style[0]).toMatchObject({ left: 315 });

      act(() => {
        handle.props.onPointerDown({ nativeEvent: { clientX: 320 } });
      });
      expect(addEventListener).toHaveBeenCalledTimes(3);

      act(() => {
        root.unmount();
      });
      expect(removeEventListener).toHaveBeenCalledTimes(3);
      expect(removeEventListener).toHaveBeenCalledWith("pointermove", expect.any(Function));
      expect(removeEventListener).toHaveBeenCalledWith("pointerup", expect.any(Function));
      expect(removeEventListener).toHaveBeenCalledWith("pointercancel", expect.any(Function));
    } finally {
      g.addEventListener = prevAdd;
      g.removeEventListener = prevRemove;
    }
  });
});

describe("sidebar collapse persistence in DeviceStore", () => {
  it("optimistically updates @paseo-bots:sidebar-collapsed", async () => {
    const key = "@paseo-bots:sidebar-collapsed";
    const store = new DeviceStore();
    const save = vi.fn(async () => true);
    store.update({
      status: "ready",
      revision: "r1",
      values: { items: {} },
      save,
      reload: async () => {},
    });

    expect(store.readItemSync(key)).toBeNull();
    await store.writeItem(key, "true");
    expect(store.readItemSync(key)).toBe("true");
    await store.writeItem(key, "false");
    expect(store.readItemSync(key)).toBe("false");
    expect(save).toHaveBeenCalled();
  });
});
