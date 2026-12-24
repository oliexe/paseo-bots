import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatStream, WEB_INITIAL_RENDER_CAP, type ChatStreamProps } from "../client/chat/Stream";
import type { ChatState } from "../client/useChat";

const mocked = vi.hoisted(() => ({
  list: { scrollToOffset: vi.fn(), scrollToIndex: vi.fn(), scrollToEnd: vi.fn() },
  measuredEnd: vi.fn(),
  resize: null as (() => void) | null,
  disconnect: vi.fn(),
  deferSettle: false,
  pendingSettle: null as (() => void) | null,
  stopSettle: vi.fn(),
  settleCalls: 0,
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" }, View: "View", Text: "Text", Pressable: "Pressable", ActivityIndicator: "ActivityIndicator",
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
  NativeModules: {},
  TurboModuleRegistry: { get: () => null },
  Animated: { Value: class { setValue() {} }, View: "AnimatedView", timing: () => ({ start: (done: (state: { finished: boolean }) => void) => done({ finished: true }), stop: () => {} }) },
}));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const React = await import("react");
  return {
    FlatList: React.forwardRef((props: object, ref) => { React.useImperativeHandle(ref, () => mocked.list); return React.createElement("FlatList", props); }),
    Icon: "Icon", useToast: () => ({ error: vi.fn() }),
  };
});
vi.mock("../client/chat/Permission", () => ({ PermissionCard: "PermissionCard" }));
vi.mock("../client/chat/FindBar", () => ({ FindBar: "FindBar" }));
vi.mock("../client/chat/stream/rows", () => ({ CompletedTurnFooter: "CompletedTurnFooter", RowContent: "RowContent", RowFrame: "RowFrame", WaitingIndicator: "WaitingIndicator", WorkingIndicator: "WorkingIndicator" }));
vi.mock("../client/chat/stream/ui", () => ({ SecondaryButton: "SecondaryButton" }));
vi.mock("../client/native", () => ({ CONTENT_MAX_WIDTH: 800, nativeTokens: () => ({ dark: true }) }));
vi.mock("../client/typography", () => ({ ui: (size: number) => size }));
vi.mock("../client/speech", () => ({ canSpeak: false, speak: vi.fn(), stopSpeaking: vi.fn() }));
vi.mock("../client/sent-attachments", () => ({ sentAttachments: () => [] }));
vi.mock("../client/ui/Tooltip", () => ({ tooltip: () => ({}) }));
vi.mock("../client/web", () => ({
  readWebStorage: () => null,
  scrollWebListToEnd: mocked.measuredEnd,
  watchWebListSize: (_list: unknown, changed: () => void) => { mocked.resize = changed; changed(); return mocked.disconnect; },
  settleWebListAtEnd: (list: unknown, onSettled: () => void) => {
    mocked.settleCalls += 1;
    mocked.measuredEnd(list);
    if (mocked.deferSettle) {
      mocked.pendingSettle = onSettled;
      return mocked.stopSettle;
    }
    onSettled();
    return mocked.stopSettle;
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReactTestRenderer | undefined;
beforeEach(() => { vi.clearAllMocks(); mocked.resize = null; mocked.deferSettle = false; mocked.pendingSettle = null; mocked.settleCalls = 0; });
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; vi.useRealTimers(); });

const entries = [
  { seqStart: 1, seqEnd: 1, timestamp: new Date(0).toISOString(), provider: "claude", item: { type: "user_message", text: "old prompt" } },
  { seqStart: 2, seqEnd: 2, timestamp: new Date(1).toISOString(), provider: "claude", item: { type: "assistant_message", text: "latest answer" } },
] as ChatState["entries"];

async function mount(overrides: Partial<ChatStreamProps> = {}) {
  const chat: ChatState = { entries, agent: null, loading: false, error: null, hasOlder: true, loadingOlder: false, retrying: false, loadOlder: vi.fn(), retry: vi.fn() };
  const props: ChatStreamProps = { colors: {} as ChatStreamProps["colors"], theme: { colors: {} } as ChatStreamProps["theme"], chat, api: null, agentId: "chat", compact: false, platform: "web", keyboardOpen: false, typeVersion: 0, ...overrides };
  await act(async () => { root = create(<ChatStream {...props} />); });
  return {
    props,
    list: () => root!.root.findByType("FlatList" as never).props,
    surface: () => root!.root.findAllByType("View" as never)[0]!.props,
    update: async (patch: Partial<ChatStreamProps>) => { Object.assign(props, patch); await act(async () => { root!.update(<ChatStream {...props} />); }); },
  };
}

const scrolled = (offset = 0, height = 2000, viewport = 500) => ({ nativeEvent: { contentOffset: { y: offset }, contentSize: { height }, layoutMeasurement: { height: viewport } } });

describe("opening chat scroll position", () => {
  it("opens Android chats as forward lists and stops following content changes when the reader drags away", async () => {
    const view = await mount({ platform: "android" });
    expect(view.list().inverted).toBe(false);
    await act(async () => { view.list().onContentSizeChange(800, 2000); });
    expect(mocked.list.scrollToEnd).toHaveBeenCalledWith({ animated: false });
    mocked.list.scrollToEnd.mockClear();
    await act(async () => {
      view.list().onScrollBeginDrag();
      view.list().onScroll(scrolled(400));
      view.list().onContentSizeChange(800, 2300);
    });
    expect(mocked.list.scrollToEnd).not.toHaveBeenCalled();
  });

  it.each([
    { offset: 1480, follow: true },
    { offset: 400, follow: false },
  ])("only follows the bottom when the Android keyboard shrinks the list near the end (offset $offset)", async ({ offset, follow }) => {
    const view = await mount({ platform: "android" });
    await act(async () => {
      view.list().onLayout({ nativeEvent: { layout: { height: 500 } } });
      view.list().onScrollBeginDrag();
      view.list().onScroll(scrolled(offset));
    });
    mocked.list.scrollToEnd.mockClear();
    await view.update({ keyboardOpen: true });
    await act(async () => { view.list().onLayout({ nativeEvent: { layout: { height: 240 } } }); });
    if (follow) expect(mocked.list.scrollToEnd).toHaveBeenCalledWith({ animated: false });
    else expect(mocked.list.scrollToEnd).not.toHaveBeenCalled();
  });

  it("keeps following late measurements after an initial estimated scroll lands above the end", async () => {
    const view = await mount();
    await act(async () => { view.list().onLayout({ nativeEvent: { layout: { height: 500 } } }); view.list().onScroll(scrolled(1100)); });
    mocked.measuredEnd.mockClear();
    await act(async () => { view.list().onContentSizeChange(800, 2300); mocked.resize?.(); });
    expect(mocked.measuredEnd).toHaveBeenCalledTimes(2);
    expect(view.props.chat.loadOlder).not.toHaveBeenCalled();
    expect(mocked.list.scrollToEnd).not.toHaveBeenCalled();
  });

  it.each(["onWheel", "onTouchStart", "onPointerDown"])("lets deliberate %s scrolling leave the bottom and load older history", async (event) => {
    const view = await mount();
    await act(async () => { view.surface()[event](); view.list().onScroll(scrolled()); });
    mocked.measuredEnd.mockClear();
    await act(async () => { mocked.resize?.(); });
    expect(mocked.measuredEnd).not.toHaveBeenCalled();
    expect(view.props.chat.loadOlder).toHaveBeenCalledOnce();
  });

  it("stops initial following for a scrolling key, including React Native event shape", async () => {
    const view = await mount();
    await act(async () => { view.surface().onKeyDown({ nativeEvent: { key: "PageUp" } }); view.list().onScroll(scrolled(800)); });
    mocked.measuredEnd.mockClear();
    mocked.resize?.();
    expect(mocked.measuredEnd).not.toHaveBeenCalled();
  });

  it("keeps loading older history when a short list cannot fill the viewport", async () => {
    const view = await mount();
    await act(async () => { view.list().onLayout({ nativeEvent: { layout: { height: 500 } } }); view.list().onContentSizeChange(800, 200); });
    expect(view.props.chat.loadOlder).toHaveBeenCalledOnce();
  });

  it("re-enables bottom following when the reader presses Scroll to bottom", async () => {
    const view = await mount();
    await act(async () => { view.surface().onWheel(); view.list().onScroll(scrolled(800)); });
    const button = root!.root.findByProps({ accessibilityLabel: "Scroll to bottom" });
    await act(async () => { button.props.onPress(); });
    expect(mocked.measuredEnd).toHaveBeenLastCalledWith(mocked.list, true);
    mocked.measuredEnd.mockClear();
    await act(async () => { view.list().onScroll(scrolled(1100)); mocked.resize?.(); });
    expect(mocked.measuredEnd).toHaveBeenCalledOnce();
  });

  it("lets a search reveal override opening follow so later layout cannot hide the result", async () => {
    await mount({ findOpen: true });
    await act(async () => { root!.root.findByType("FindBar" as never).props.onQuery("old prompt"); });
    expect(mocked.list.scrollToIndex).toHaveBeenCalledWith({ index: 0, animated: false, viewPosition: 0.3 });
    mocked.measuredEnd.mockClear();
    mocked.resize?.();
    expect(mocked.measuredEnd).not.toHaveBeenCalled();
  });

  it("lets a saved-message reveal override opening follow", async () => {
    const view = await mount();
    const bookmark = { botId: "bot", hostId: "host", chatId: "chat", rowKey: "e1", role: "user" as const, messageAt: 0, chatTitle: "chat", createdAt: new Date(0).toISOString() };
    const complete = vi.fn();
    await view.update({ chat: { ...view.props.chat, agent: { status: "idle", pendingPermissions: [] } as unknown as NonNullable<ChatState["agent"]> }, revealBookmark: bookmark, onRevealComplete: complete });
    expect(mocked.list.scrollToIndex).toHaveBeenCalledWith({ index: 0, animated: false, viewPosition: 0.3 });
    expect(complete).toHaveBeenCalled();
    mocked.measuredEnd.mockClear();
    mocked.resize?.();
    expect(mocked.measuredEnd).not.toHaveBeenCalled();
  });

  it("keeps iOS scrolling inverted and releases the web observer on unmount", async () => {
    const webView = await mount();
    expect(webView.list().inverted).toBe(false);
    await act(async () => { root!.unmount(); });
    root = undefined;
    expect(mocked.disconnect).toHaveBeenCalledOnce();
    mocked.measuredEnd.mockClear();
    mocked.resize = null;
    const nativeView = await mount({ platform: "ios" });
    expect(nativeView.list().inverted).toBe(true);
    expect(mocked.resize).toBeNull();
    await act(async () => { nativeView.list().onScroll(scrolled(100)); });
    expect(mocked.measuredEnd).not.toHaveBeenCalled();
  });

  it("renders up to the web initial window cap on forward lists while keeping native inverted lists at 12", async () => {
    const makeEntries = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        seqStart: i + 1,
        seqEnd: i + 1,
        timestamp: new Date(i).toISOString(),
        provider: "claude",
        item: { type: "user_message", text: `message ${i}` },
      })) as ChatState["entries"];

    const baseChat = { agent: null, loading: false, error: null, hasOlder: true, loadingOlder: false, retrying: false, loadOlder: vi.fn(), retry: vi.fn() };

    const shortWeb = await mount({ chat: { ...baseChat, entries: makeEntries(2) } });
    expect(shortWeb.list().initialNumToRender).toBe(12);
    expect(shortWeb.list().maxToRenderPerBatch).toBe(30);
    await act(async () => { root!.unmount(); });
    root = undefined;

    const mediumWeb = await mount({ chat: { ...baseChat, entries: makeEntries(35) } });
    expect(mediumWeb.list().initialNumToRender).toBe(35);
    expect(mediumWeb.list().maxToRenderPerBatch).toBe(30);
    await act(async () => { root!.unmount(); });
    root = undefined;

    const longWeb = await mount({ chat: { ...baseChat, entries: makeEntries(250) } });
    expect(longWeb.list().initialNumToRender).toBe(WEB_INITIAL_RENDER_CAP);
    expect(longWeb.list().maxToRenderPerBatch).toBe(30);
    await act(async () => { root!.unmount(); });
    root = undefined;

    const nativeView = await mount({ platform: "ios", chat: { ...baseChat, entries: makeEntries(35) } });
    expect(nativeView.list().initialNumToRender).toBe(12);
    expect(nativeView.list().maxToRenderPerBatch).toBeUndefined();
  });

  it("hides a cached web chat until initial bottom scroll settles, without flashing a loading spinner", async () => {
    mocked.deferSettle = true;
    const view = await mount();
    expect(mocked.settleCalls).toBe(1);
    expect(view.list().style.opacity).toBe(0);
    expect(root!.root.findAllByType("ActivityIndicator" as never)).toHaveLength(0);
    expect(root!.root.findAllByProps({ accessibilityLabel: "Scroll to bottom" })).toHaveLength(0);

    await act(async () => { mocked.pendingSettle?.(); });
    expect(view.list().style.opacity).toBe(1);
    expect(mocked.stopSettle).toHaveBeenCalledOnce();
  });

  it("keeps the loading overlay up while an uncached web chat settles at the bottom", async () => {
    mocked.deferSettle = true;
    const baseChat = { agent: null, error: null, hasOlder: false, loadingOlder: false, retrying: false, loadOlder: vi.fn(), retry: vi.fn() };
    const view = await mount({ chat: { ...baseChat, entries: [], loading: true } });
    expect(root!.root.findAllByType("ActivityIndicator" as never).length).toBeGreaterThan(0);

    await view.update({ chat: { ...baseChat, entries, loading: false } });
    expect(mocked.settleCalls).toBe(1);
    expect(view.list().style.opacity).toBe(0);
    expect(root!.root.findAllByType("ActivityIndicator" as never).length).toBeGreaterThan(0);

    await act(async () => { mocked.pendingSettle?.(); });
    expect(view.list().style.opacity).toBe(1);
    expect(root!.root.findAllByType("ActivityIndicator" as never)).toHaveLength(0);
  });

  it("reveals immediately on user scroll or bookmark jump instead of holding opacity at 0", async () => {
    mocked.deferSettle = true;
    const view = await mount();
    expect(view.list().style.opacity).toBe(0);
    await act(async () => { view.surface().onWheel(); });
    expect(view.list().style.opacity).toBe(1);
    expect(mocked.stopSettle).toHaveBeenCalledOnce();
    await act(async () => { root!.unmount(); });
    root = undefined;

    mocked.settleCalls = 0;
    const bookmark = { botId: "bot", hostId: "host", chatId: "chat", rowKey: "e1", role: "user" as const, messageAt: 0, chatTitle: "chat", createdAt: new Date(0).toISOString() };
    const bookmarkedView = await mount({ revealBookmark: bookmark });
    expect(bookmarkedView.list().style.opacity).toBe(1);
    expect(mocked.settleCalls).toBe(0);
  });

  it("keeps empty chats visible everywhere and holds a populated native list until its opening pin settles", async () => {
    mocked.deferSettle = true;
    const emptyChat = { entries: [], agent: null, loading: false, error: null, hasOlder: false, loadingOlder: false, retrying: false, loadOlder: vi.fn(), retry: vi.fn() };
    const emptyWeb = await mount({ chat: emptyChat });
    expect(emptyWeb.list().style.opacity).toBe(1);
    expect(mocked.settleCalls).toBe(0);
    await act(async () => { root!.unmount(); });
    root = undefined;

    const emptyNative = await mount({ platform: "ios", chat: emptyChat });
    expect(emptyNative.list().style.opacity).toBe(1);
    expect(mocked.settleCalls).toBe(0);
    await act(async () => { root!.unmount(); });
    root = undefined;

    const nativeView = await mount({ platform: "ios" });
    expect(nativeView.list().style.opacity).toBe(0);
    expect(nativeView.list().maintainVisibleContentPosition).toBeUndefined();
    expect(mocked.settleCalls).toBe(0);
  });

  it("pins an opening iOS chat to the bottom through layout changes and releases it on a reader drag", async () => {
    vi.useFakeTimers();
    const view = await mount({ platform: "ios" });
    expect(view.list().inverted).toBe(true);
    expect(view.list().style.opacity).toBe(0);
    expect(view.list().maintainVisibleContentPosition).toBeUndefined();

    // Initial layout and native content-position keeping can land away from 0.
    await act(async () => {
      view.list().onLayout({ nativeEvent: { layout: { height: 600 } } });
      view.list().onContentSizeChange(800, 2400);
      view.list().onScroll(scrolled(900, 2400, 600));
    });
    expect(mocked.list.scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    expect(view.list().style.opacity).toBe(0);

    await act(async () => { vi.advanceTimersByTime(200); });
    expect(view.list().style.opacity).toBe(1);
    expect(view.list().maintainVisibleContentPosition).toEqual({ minIndexForVisible: 0, autoscrollToTopThreshold: 0 });
    expect(root!.root.findAllByProps({ accessibilityLabel: "Scroll to bottom" })).toHaveLength(0);

    mocked.list.scrollToOffset.mockClear();
    await act(async () => { view.list().onContentSizeChange(800, 2800); });
    expect(mocked.list.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: false });

    // The reader drags into history: following stops and later content growth leaves the view alone.
    mocked.list.scrollToOffset.mockClear();
    await act(async () => {
      view.list().onScrollBeginDrag();
      view.list().onScroll(scrolled(700, 2800, 600));
      view.list().onContentSizeChange(800, 3000);
    });
    expect(mocked.list.scrollToOffset).not.toHaveBeenCalled();
    expect(root!.root.findAllByProps({ accessibilityLabel: "Scroll to bottom" }).length).toBeGreaterThan(0);
  });

  it("pins an opening Android chat across virtualization batches and ignores estimated mid-list scroll reports", async () => {
    vi.useFakeTimers();
    const view = await mount({ platform: "android" });
    expect(view.list().inverted).toBe(false);
    expect(view.list().style.opacity).toBe(0);

    await act(async () => {
      view.list().onLayout({ nativeEvent: { layout: { height: 600 } } });
      view.list().onContentSizeChange(800, 3000);
    });
    expect(mocked.list.scrollToEnd).toHaveBeenCalledWith({ animated: false });
    expect(view.list().style.opacity).toBe(0);

    mocked.list.scrollToEnd.mockClear();
    await act(async () => {
      vi.advanceTimersByTime(50);
      view.list().onContentSizeChange(800, 4200);
    });
    expect(mocked.list.scrollToEnd).toHaveBeenCalledWith({ animated: false });
    expect(view.list().style.opacity).toBe(0);

    await act(async () => { vi.advanceTimersByTime(200); });
    expect(view.list().style.opacity).toBe(1);

    // The list reported an estimated offset while the batch was still being measured: stay attached.
    mocked.list.scrollToEnd.mockClear();
    await act(async () => {
      view.list().onScroll(scrolled(1000, 4200, 600));
      view.list().onContentSizeChange(800, 4600);
    });
    expect(mocked.list.scrollToEnd).toHaveBeenCalledWith({ animated: false });
    expect(root!.root.findAllByProps({ accessibilityLabel: "Scroll to bottom" })).toHaveLength(0);

    // Layout changes while attached keep the end pinned; after a drag they do not.
    mocked.list.scrollToEnd.mockClear();
    await act(async () => { view.list().onLayout({ nativeEvent: { layout: { height: 320 } } }); });
    expect(mocked.list.scrollToEnd).toHaveBeenCalledWith({ animated: false });
    mocked.list.scrollToEnd.mockClear();
    await act(async () => {
      view.list().onScrollBeginDrag();
      view.list().onScroll(scrolled(500, 4600, 320));
      view.list().onLayout({ nativeEvent: { layout: { height: 600 } } });
    });
    expect(mocked.list.scrollToEnd).not.toHaveBeenCalled();
  });
});
