import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatConfigPatch, ChatControlOverride, ProviderCatalogEntry } from "../client/chat/composer/controls-logic";
import type { BotHost } from "../client/data";
import { Composer } from "../client/chat/Composer";
import { makeBot } from "./helpers";

const state = vi.hoisted(() => ({
  menuSpec: null as null | { title: string; entries: { label: string; selected?: boolean; onSelect(): void }[] },
  menuOpen: vi.fn((spec: { title: string; entries: { label: string; selected?: boolean; onSelect(): void }[] }) => {
    state.menuSpec = spec;
  }),
  toastError: vi.fn(),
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
    ProviderIcon: "ProviderIcon",
    Modal: Object.assign("Modal", { Content: "ModalContent" }),
    ScrollView: "ScrollView",
    SettingsAction: "SettingsAction",
    SettingsCard: "SettingsCard",
    SettingsRow: "SettingsRow",
    TextInput: React.forwardRef((props: object, _ref) => React.createElement("TextInput", props)),
    useToast: () => ({ error: state.toastError, show: vi.fn() }),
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
  measureAnchor: vi.fn(async () => ({ x: 20, y: 500, width: 120, height: 28 })),
  useMenu: () => ({ open: state.menuOpen, close: vi.fn() }),
}));
vi.mock("../client/ui/Tooltip", () => ({ tooltip: (label: string) => ({ "data-tooltip": label }) }));
vi.mock("../client/web", () => ({
  createTextMeasurer: () => ({ measure: () => 36, dispose: () => {} }),
  decodeUtf8: () => "",
  domNode: () => null,
  focusWithRetries: vi.fn(),
  listenForFileDrop: () => () => {},
  listenForImagePaste: () => () => {},
  observeWidth: () => () => {},
  pickFileHandles: vi.fn(async () => []),
  readWebStorage: () => null,
  surfaceIsVisible: () => true,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const providerEntry: ProviderCatalogEntry = {
  provider: "antigravity",
  label: "Antigravity",
  defaultModeId: "auto",
  modes: [
    { id: "default", label: "Default" },
    { id: "auto", label: "Auto" },
    { id: "plan", label: "Plan" },
  ],
  models: [
    {
      id: "gemini-4-neon",
      label: "Gemini 4 Neon",
      isDefault: true,
      thinkingOptions: [
        { id: "low", label: "Low" },
        { id: "high", label: "High", isDefault: true },
      ],
    },
    {
      id: "claude-opus-5-5",
      label: "Opus 5.5",
      thinkingOptions: [{ id: "medium", label: "Medium", isDefault: true }],
    },
  ],
};

let root: ReactTestRenderer | undefined;
let seq = 0;

beforeEach(() => {
  vi.clearAllMocks();
  state.menuSpec = null;
  state.paseo = {};
  seq += 1;
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
});

async function mountComposer(options: {
  agentId?: string | null;
  isLocal?: boolean;
  compact?: boolean;
  onDraftOverride?: (patch: ChatControlOverride) => void;
  onConfigureChat?: (patch: ChatConfigPatch) => Promise<void>;
} = {}) {
  const isLocal = options.isLocal ?? true;
  const agentId = options.agentId === undefined ? `agent-${seq}` : options.agentId;
  const onConfigureChat = options.onConfigureChat ?? vi.fn(async () => {});
  const onDraftOverride = options.onDraftOverride ?? vi.fn();

  const host = {
    key: `host-${seq}`,
    id: `host-${seq}`,
    label: isLocal ? "Local" : "Remote",
    isLocal,
    online: true,
    api: { agents: { ref: () => ({ send: vi.fn(), commands: async () => ({ commands: [], error: null }) }) } },
  } as unknown as BotHost;

  const bot = makeBot({
    provider: "antigravity",
    model: "claude-opus-5-5",
    thinkingOptionId: "medium",
    modeId: "plan",
  });

  const agent = agentId
    ? ({
        id: agentId,
        provider: "antigravity",
        model: "gemini-4-neon",
        thinkingOptionId: "low",
        currentModeId: "auto",
        pendingPermissions: [],
        lastUsage: null,
        status: "idle",
      } as never)
    : null;

  await act(async () => {
    root = create(
      <Composer
        colors={{
          surface0: "#000",
          surface1: "#111",
          surface2: "#222",
          foreground: "#fff",
          foregroundMuted: "#aaa",
          border: "#333",
          accent: "#0af",
          accentForeground: "#000",
        } as never}
        bot={bot}
        host={host}
        agentId={agentId}
        agent={agent}
        providerEntry={providerEntry}
        onDraftOverride={onDraftOverride}
        onConfigureChat={isLocal && agentId ? onConfigureChat : undefined}
        running={false}
        layout={{ compact: options.compact ?? false, platform: "web" }}
        keyboardOpen={false}
        onStart={vi.fn(async () => {})}
      />,
    );
    await Promise.resolve();
  });

  const input = () => root!.root.findByType("TextInput" as never);
  const pressShortcut = async (key: string, mods: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; code?: string } = {}) => {
    await act(async () => {
      input().props.onKeyPress({ nativeEvent: { key, ...mods }, preventDefault: vi.fn() });
      await Promise.resolve();
    });
  };

  return { onConfigureChat, onDraftOverride, pressShortcut };
}

describe("Composer runtime agent controls UI & shortcuts", () => {
  it("displays live runtime model, thinking, and mode even when bot defaults differ (#54)", async () => {
    await mountComposer();
    expect(root!.root.findByProps({ accessibilityLabel: "Model: Gemini 4 Neon" }).props.disabled).toBe(false);
    expect(root!.root.findByProps({ accessibilityLabel: "Thinking: Low" }).props.disabled).toBe(false);
    expect(root!.root.findByProps({ accessibilityLabel: "Mode: Auto" }).props.disabled).toBe(false);
  });

  it("handles Mod+/ and Mod+Shift+/ via onKeyPress fallback and leaves Shift+Tab unbound", async () => {
    const onConfigureChat = vi.fn(async () => {});
    const { pressShortcut } = await mountComposer({ onConfigureChat });

    // Shift+Tab must remain free for focus traversal and not trigger mode changes in fallback mode.
    await pressShortcut("Tab", { shiftKey: true });
    expect(onConfigureChat).not.toHaveBeenCalled();

    await pressShortcut("/", { metaKey: true, shiftKey: true });
    expect(onConfigureChat).toHaveBeenCalledWith({ thinkingOptionId: "high" });

    await pressShortcut("/", { metaKey: true });
    expect(state.menuOpen).toHaveBeenCalledTimes(1);
    expect(state.menuSpec?.title).toBe("Model");
    const opus = state.menuSpec?.entries.find((item) => item.label === "Opus 5.5");
    await act(async () => {
      opus?.onSelect();
      await Promise.resolve();
    });
    expect(onConfigureChat).toHaveBeenCalledWith({ modelId: "claude-opus-5-5", thinkingOptionId: "medium" });
  });

  it("updates draft overrides when no active agent exists yet", async () => {
    const onDraftOverride = vi.fn();
    const onConfigureChat = vi.fn(async () => {});
    const { pressShortcut } = await mountComposer({ agentId: null, onDraftOverride, onConfigureChat });

    await pressShortcut("/", { metaKey: true });
    expect(state.menuOpen).toHaveBeenCalledTimes(1);
    const neon = state.menuSpec?.entries.find((item) => item.label === "Gemini 4 Neon");
    await act(async () => {
      neon?.onSelect();
      await Promise.resolve();
    });
    expect(onDraftOverride).toHaveBeenCalledWith({ model: "gemini-4-neon", thinkingOptionId: "high" });
    expect(onConfigureChat).not.toHaveBeenCalled();
  });

  it("renders delegated cross-host active chats as read-only and ignores shortcuts", async () => {
    const onConfigureChat = vi.fn(async () => {});
    const { pressShortcut } = await mountComposer({ isLocal: false, onConfigureChat });

    const modelBtn = root!.root.findByProps({ accessibilityLabel: "Model: Gemini 4 Neon" });
    expect(modelBtn.props.disabled).toBe(true);
    await pressShortcut("Tab", { shiftKey: true });
    await pressShortcut("/", { metaKey: true });
    expect(state.menuOpen).not.toHaveBeenCalled();
    expect(onConfigureChat).not.toHaveBeenCalled();
  });

  it("folds Thinking and Mode triggers into compact icon-only controls on narrow screens", async () => {
    await mountComposer({ compact: true });
    const thinkingBtn = root!.root.findByProps({ accessibilityLabel: "Thinking: Low" });
    const modeBtn = root!.root.findByProps({ accessibilityLabel: "Mode: Auto" });
    expect(thinkingBtn.props.style.width).toBe(28);
    expect(modeBtn.props.style.width).toBe(28);
  });
});
