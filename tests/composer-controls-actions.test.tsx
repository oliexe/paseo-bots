import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderCatalogEntry } from "../client/chat/composer/controls-logic";
import { COMPOSER_ACTION_SCOPE, COMPOSER_ACTIONS } from "../client/chat/composer/shortcuts";
import type { BotHost } from "../client/data";
import { Composer } from "../client/chat/Composer";
import { makeBot } from "./helpers";

const state = vi.hoisted(() => ({
  paseo: {},
  scopeCalls: [] as { name: string; active?: boolean }[],
  handlers: new Map<string, { handler: () => void; enabled?: boolean; scope?: unknown }>(),
  menuSpec: null as null | { title: string; entries: { label: string; selected?: boolean; onSelect(): void }[] },
  menuOpen: vi.fn((spec: { title: string; entries: { label: string; selected?: boolean; onSelect(): void }[] }) => {
    state.menuSpec = spec;
  }),
  useActionScope: vi.fn((name: string, options?: { active?: boolean }) => {
    state.scopeCalls.push({ name, active: options?.active });
    return { name, active: options?.active };
  }),
  useActionHandler: vi.fn((action: string, handler: () => void, options?: { enabled?: boolean; scope?: unknown }) => {
    state.handlers.set(action, { handler, enabled: options?.enabled, scope: options?.scope });
  }),
}));

vi.mock("@getpaseo/plugin/client", () => ({
  usePaseo: () => state.paseo,
  useRpc: () => vi.fn(),
  useSettings: () => ({ status: "ready", values: {} }),
  useActionScope: state.useActionScope,
  useActionHandler: state.useActionHandler,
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
  provider: "anthropic",
  label: "Anthropic",
  defaultModeId: "auto",
  modes: [
    { id: "default", label: "Default" },
    { id: "auto", label: "Auto" },
    { id: "plan", label: "Plan" },
  ],
  models: [
    {
      id: "claude-sonnet-4-6",
      label: "Claude Sonnet 4.6",
      isDefault: true,
      thinkingOptions: [
        { id: "low", label: "Low" },
        { id: "high", label: "High", isDefault: true },
      ],
    },
    { id: "claude-opus-4-6", label: "Claude Opus 4.6" },
  ],
};

let root: ReactTestRenderer | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  state.scopeCalls = [];
  state.handlers.clear();
  state.menuSpec = null;
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
});

describe("Composer plugin action shortcuts path", () => {
  it("gates action scope on TextInput focus, dispatches action handlers, and skips onKeyPress fallback", async () => {
    const onConfigureChat = vi.fn(async () => {});
    const host = {
      key: "host-actions",
      id: "host-actions",
      label: "Local",
      isLocal: true,
      online: true,
      api: { agents: { ref: () => ({ send: vi.fn(), commands: async () => ({ commands: [], error: null }) }) } },
    } as unknown as BotHost;
    const bot = makeBot({ provider: "anthropic" });
    const agent = {
      id: "agent-actions",
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      thinkingOptionId: "low",
      currentModeId: "auto",
      pendingPermissions: [],
      lastUsage: null,
      status: "idle",
    } as never;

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
          agentId="agent-actions"
          agent={agent}
          providerEntry={providerEntry}
          onConfigureChat={onConfigureChat}
          running={false}
          layout={{ compact: false, platform: "web" }}
          keyboardOpen={false}
          onStart={vi.fn(async () => {})}
        />,
      );
      await Promise.resolve();
    });

    // Scope starts inactive until TextInput receives focus.
    expect(state.scopeCalls.at(-1)).toEqual({ name: COMPOSER_ACTION_SCOPE, active: false });

    const input = root!.root.findByType("TextInput" as never);
    await act(async () => {
      input.props.onFocus();
    });
    expect(state.scopeCalls.at(-1)).toEqual({ name: COMPOSER_ACTION_SCOPE, active: true });

    // Registered plugin action handlers operate normally while scoped.
    await act(async () => {
      state.handlers.get(COMPOSER_ACTIONS.effortCycle)!.handler();
      await Promise.resolve();
    });
    expect(onConfigureChat).toHaveBeenCalledWith({ thinkingOptionId: "high" });

    await act(async () => {
      state.handlers.get(COMPOSER_ACTIONS.modeCycle)!.handler();
      await Promise.resolve();
    });
    expect(onConfigureChat).toHaveBeenCalledWith({ modeId: "plan" });

    await act(async () => {
      state.handlers.get(COMPOSER_ACTIONS.modelToggle)!.handler();
      await Promise.resolve();
    });
    expect(state.menuOpen).toHaveBeenCalledTimes(1);
    expect(state.menuSpec?.title).toBe("Model");

    // When plugin actions exist, onKeyPress fallback must not fire (so rebinding in Settings -> Shortcuts is honored).
    onConfigureChat.mockClear();
    state.menuOpen.mockClear();
    await act(async () => {
      input.props.onKeyPress({ nativeEvent: { key: "/", metaKey: true }, preventDefault: vi.fn() });
      input.props.onKeyPress({ nativeEvent: { key: "/", metaKey: true, shiftKey: true }, preventDefault: vi.fn() });
      await Promise.resolve();
    });
    expect(state.menuOpen).not.toHaveBeenCalled();
    expect(onConfigureChat).not.toHaveBeenCalled();

    // Focusing elsewhere deactivates the composer action scope.
    await act(async () => {
      input.props.onBlur();
    });
    expect(state.scopeCalls.at(-1)).toEqual({ name: COMPOSER_ACTION_SCOPE, active: false });
  });

  it("renders Agent steps inside AgentControls on desktop/compact, omits repeated icons, and stays editable when read-only", async () => {
    const onStepsLevelChange = vi.fn();
    const remoteHost = {
      key: "remote-host",
      id: "remote-host",
      label: "Remote",
      isLocal: false,
      online: true,
      api: { agents: { ref: () => ({ send: vi.fn(), commands: async () => ({ commands: [], error: null }) }) } },
    } as unknown as BotHost;
    const bot = makeBot({ provider: "anthropic" });
    const closedAgent = {
      id: "closed-agent",
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      thinkingOptionId: "low",
      currentModeId: "auto",
      pendingPermissions: [],
      lastUsage: null,
      status: "archived",
      archivedAt: "2026-12-16T00:00:00Z",
    } as never;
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

    await act(async () => {
      root = create(
        <Composer
          colors={colors}
          bot={bot}
          host={remoteHost}
          agentId="closed-agent"
          agent={closedAgent}
          providerEntry={providerEntry}
          stepsLevel="simple"
          onStepsLevelChange={onStepsLevelChange}
          running={false}
          layout={{ compact: false, platform: "web" }}
          keyboardOpen={false}
          onStart={vi.fn(async () => {})}
        />,
      );
      await Promise.resolve();
    });

    // Even when live model/mode patching is disabled (remote + archived), Agent steps stays clickable.
    const stepsButton = root!.root.findByProps({ accessibilityLabel: "Agent steps: Simple" });
    expect(stepsButton.props.disabled).toBe(false);
    await act(async () => {
      stepsButton.props.onPress();
      await Promise.resolve();
    });
    expect(state.menuSpec?.title).toBe("Agent steps");
    expect(state.menuSpec?.entries.map((entry) => entry.label)).toEqual(["Simple", "Standard", "Detailed"]);
    expect(state.menuSpec?.entries.every((entry) => !("icon" in entry) || !(entry as { icon?: unknown }).icon)).toBe(true);
    expect(state.menuSpec?.entries[0]?.selected).toBe(true);
    state.menuSpec?.entries[2]?.onSelect();
    expect(onStepsLevelChange).toHaveBeenCalledWith("detailed");

    // Compact layout renders the visible dot level marker for native/narrow screens without tooltips.
    await act(async () => {
      root!.update(
        <Composer
          colors={colors}
          bot={bot}
          host={remoteHost}
          agentId="closed-agent"
          agent={closedAgent}
          providerEntry={providerEntry}
          stepsLevel="detailed"
          onStepsLevelChange={onStepsLevelChange}
          running={false}
          layout={{ compact: true, platform: "ios" }}
          keyboardOpen={false}
          onStart={vi.fn(async () => {})}
        />,
      );
    });
    expect(root!.root.findByProps({ testID: "agent-steps-dots-3" })).toBeTruthy();
  });
});
