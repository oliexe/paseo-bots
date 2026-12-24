import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../client/chat/Composer";
import { queueMessage, takeQueuedMessage } from "../client/chat/composer/drafts";
import { composerDraftKey, type SendBehavior } from "../client/chat/composer/logic";
import { isQueueFailedPaused, isQueuePaused, setQueueFailedPaused, setQueuePaused } from "../client/chat/composer/queue-pause";
import type { BotHost } from "../client/data";
import { makeBot } from "./helpers";

const state = vi.hoisted(() => ({
  sendBehavior: "queue" as SendBehavior,
  paseo: {},
}));

vi.mock("@getpaseo/plugin/client", () => ({
  usePaseo: () => state.paseo,
  useRpc: () => vi.fn(),
  useSettings: () => ({ status: "ready", values: {} }),
}));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const React = await import("react");
  return {
    Icon: "Icon",
    Modal: Object.assign("Modal", { Content: "ModalContent" }),
    ScrollView: "ScrollView",
    SettingsAction: "SettingsAction",
    SettingsCard: "SettingsCard",
    SettingsRow: "SettingsRow",
    TextInput: React.forwardRef((props: object, _ref) => React.createElement("TextInput", props)),
    useToast: () => ({ error: vi.fn(), show: vi.fn() }),
  };
});
vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
  NativeModules: {},
  Platform: { OS: "web", select: (options: Record<string, unknown>) => options.web ?? options.default },
  Pressable: "Pressable",
  Text: "Text",
  TurboModuleRegistry: { get: () => null },
  View: "View",
  useWindowDimensions: () => ({ width: 1000, height: 800 }),
}));
vi.mock("../client/AttachmentPill", () => ({
  AttachmentPill: "AttachmentPill",
  PendingAttachmentPill: "PendingAttachmentPill",
}));
vi.mock("../client/keyboard", () => ({ homeIndicatorInset: () => 0 }));
vi.mock("../client/native", () => ({
  CONTENT_MAX_WIDTH: 768,
  errorText: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  nativeTokens: () => ({ dark: true, borderAccent: "#333", foregroundExtraMuted: "#666" }),
  placeholderColor: () => "#888",
  useHover: () => ({ hovered: false, hoverProps: {} }),
}));
vi.mock("../client/stop-agent", () => ({ stopAgent: vi.fn() }));
vi.mock("../client/typography", () => ({ content: () => 15, ui: (size: number) => size }));
vi.mock("../client/ui/Menu", () => ({
  measureAnchor: vi.fn(async () => ({ x: 1, y: 1, width: 28, height: 28 })),
  useMenu: () => ({ open: vi.fn() }),
}));
vi.mock("../client/ui/Tooltip", () => ({ tooltip: () => ({}) }));
vi.mock("../client/web", () => ({
  createTextMeasurer: () => ({ measure: () => 36, dispose: () => {} }),
  decodeUtf8: () => "",
  domNode: () => null,
  focusWithRetries: vi.fn(),
  listenForFileDrop: () => () => {},
  listenForImagePaste: () => () => {},
  observeWidth: () => () => {},
  pickFileHandles: vi.fn(async () => []),
  readWebStorage: (key: string) =>
    key === "@paseo:app-settings" ? JSON.stringify({ sendBehavior: state.sendBehavior }) : null,
  surfaceIsVisible: () => true,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = {
  surface0: "#000",
  surface1: "#111",
  surface2: "#222",
  foreground: "#fff",
  foregroundMuted: "#aaa",
  border: "#333",
  accent: "#0af",
  accentForeground: "#000",
} as never;

let root: ReactTestRenderer | undefined;
let seq = 0;

function makeFixture() {
  seq += 1;
  const bot = makeBot({ id: `bot-${seq}` });
  const hostKey = `host-${seq}`;
  const agentId = `agent-${seq}`;
  const draftKey = composerDraftKey(hostKey, bot.id, agentId);
  const sendMock = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {});
  const host = {
    key: hostKey,
    id: hostKey,
    label: "Local",
    isLocal: true,
    online: true,
    api: { agents: { ref: () => ({ send: sendMock, commands: async () => ({ commands: [], error: null }) }) } },
  } as unknown as BotHost;
  const render = (props: { running?: boolean; active?: boolean; agentId?: string | null; onStart?: () => Promise<void> } = {}) => (
    <Composer
      colors={colors}
      bot={bot}
      host={host}
      agentId={props.agentId === undefined ? agentId : props.agentId}
      running={props.running ?? false}
      active={props.active ?? true}
      layout={{ compact: false, platform: "web" }}
      keyboardOpen={false}
      onStart={props.onStart ?? vi.fn(async () => {})}
    />
  );
  return { draftKey, sendMock, render };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
});

describe("Composer queue failure pause across remounts", () => {
  it("does not resend a failed-paused queue after unmount/remount hidden or returning active", async () => {
    const f = makeFixture();
    f.sendMock.mockRejectedValueOnce(new Error("offline"));
    queueMessage(f.draftKey, { id: "q-1", text: "queued", attachments: [] });

    await act(async () => {
      root = create(f.render({ running: false, active: true }));
      await Promise.resolve();
    });
    expect(f.sendMock).toHaveBeenCalledTimes(1);
    expect(isQueueFailedPaused(f.draftKey)).toBe(true);
    expect(isQueuePaused(f.draftKey)).toBe(false);

    await act(async () => {
      root!.unmount();
    });
    root = undefined;
    f.sendMock.mockClear();

    await act(async () => {
      root = create(f.render({ running: false, active: false }));
      await Promise.resolve();
    });
    expect(f.sendMock).not.toHaveBeenCalled();

    await act(async () => {
      root!.update(f.render({ running: false, active: true }));
      await Promise.resolve();
    });
    expect(f.sendMock).not.toHaveBeenCalled();
  });

  it("persists failure pause when a drain fails after unmount", async () => {
    const f = makeFixture();
    let rejectSend!: (error: Error) => void;
    f.sendMock.mockImplementationOnce(
      () => new Promise<void>((_, reject) => { rejectSend = reject; }),
    );
    queueMessage(f.draftKey, { id: "q-1", text: "queued", attachments: [] });

    await act(async () => {
      root = create(f.render({ running: false, active: true }));
      await Promise.resolve();
    });
    expect(f.sendMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      root!.unmount();
    });
    root = undefined;

    await act(async () => {
      rejectSend(new Error("dropped while hidden"));
      await Promise.resolve();
    });
    expect(isQueueFailedPaused(f.draftKey)).toBe(true);

    f.sendMock.mockClear();
    await act(async () => {
      root = create(f.render({ running: false, active: false }));
      await Promise.resolve();
    });
    expect(f.sendMock).not.toHaveBeenCalled();
    await act(async () => {
      root!.update(f.render({ running: false, active: true }));
      await Promise.resolve();
    });
    expect(f.sendMock).not.toHaveBeenCalled();
  });

  it("never auto-drains while inactive and resumes failure pause after the agent runs again (unlike user stop)", async () => {
    const f = makeFixture();
    queueMessage(f.draftKey, { id: "q-1", text: "queued", attachments: [] });

    await act(async () => {
      root = create(f.render({ running: false, active: false }));
      await Promise.resolve();
    });
    expect(f.sendMock).not.toHaveBeenCalled();

    f.sendMock.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      root!.update(f.render({ running: false, active: true }));
      await Promise.resolve();
    });
    expect(f.sendMock).toHaveBeenCalledTimes(1);
    expect(isQueueFailedPaused(f.draftKey)).toBe(true);

    f.sendMock.mockClear();
    await act(async () => {
      root!.update(f.render({ running: true, active: true }));
      await Promise.resolve();
    });
    expect(isQueueFailedPaused(f.draftKey)).toBe(false);
    await act(async () => {
      root!.update(f.render({ running: false, active: true }));
      await Promise.resolve();
    });
    expect(f.sendMock).toHaveBeenCalledTimes(1);

    setQueuePaused(f.draftKey, true);
    queueMessage(f.draftKey, { id: "q-2", text: "after stop", attachments: [] });
    f.sendMock.mockClear();
    await act(async () => {
      root!.update(f.render({ running: true, active: true }));
      await Promise.resolve();
    });
    await act(async () => {
      root!.update(f.render({ running: false, active: true }));
      await Promise.resolve();
    });
    expect(f.sendMock).not.toHaveBeenCalled();
    expect(isQueuePaused(f.draftKey)).toBe(true);
    setQueuePaused(f.draftKey, false);
    setQueueFailedPaused(f.draftKey, false);
    takeQueuedMessage(f.draftKey, "q-2");
  });

  it("still sends explicitly in draft chats and via Send now after a failure pause", async () => {
    const f = makeFixture();
    const onStart = vi.fn(async () => {});
    await act(async () => {
      root = create(f.render({ agentId: null, onStart }));
      await Promise.resolve();
    });
    await act(async () => {
      root!.root.findByType("TextInput" as never).props.onChangeText("hello draft");
      await Promise.resolve();
    });
    await act(async () => {
      root!.root.findByType("TextInput" as never).props.onKeyPress({ nativeEvent: { key: "Enter" }, preventDefault: vi.fn() });
      await Promise.resolve();
    });
    expect(onStart).toHaveBeenCalledTimes(1);

    await act(async () => {
      root!.unmount();
    });
    root = undefined;

    setQueueFailedPaused(f.draftKey, true);
    queueMessage(f.draftKey, { id: "q-now", text: "retry me", attachments: [] });
    await act(async () => {
      root = create(f.render({ running: false, active: true }));
      await Promise.resolve();
    });
    expect(f.sendMock).not.toHaveBeenCalled();
    await act(async () => {
      root!.root.findByProps({ accessibilityLabel: "Send queued message now" }).props.onPress();
      await Promise.resolve();
    });
    expect(f.sendMock).toHaveBeenCalledTimes(1);
    expect(isQueueFailedPaused(f.draftKey)).toBe(false);
  });
});
