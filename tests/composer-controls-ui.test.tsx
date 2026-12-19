import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatConfigPatch, ChatControlOverride, PickerAgentProfile, ProviderCatalogEntry, ProviderOptionControl, StagedProviderSwitch } from "../client/chat/composer/controls-logic";
import type { BotHost } from "../client/data";
import { Composer } from "../client/chat/Composer";
import { makeBot } from "./helpers";

const state = vi.hoisted(() => ({
  menuSpec: null as null | {
    title: string;
    entries?: { label: string; selected?: boolean; onSelect(): void }[];
    render?: (onClose: () => void) => unknown;
  },
  menuOpen: vi.fn((spec: {
    title: string;
    entries?: { label: string; selected?: boolean; onSelect(): void }[];
    render?: (onClose: () => void) => unknown;
  }) => {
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
    Modal: Object.assign(
      (props: { children?: import("react").ReactNode }) => React.createElement("Modal", props, props.children),
      { Content: "ModalContent" },
    ),
    ScrollView: "ScrollView",
    SettingsAction: "SettingsAction",
    SettingsCard: "SettingsCard",
    SettingsRow: "SettingsRow",
    SettingsSection: "SettingsSection",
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
  ScrollView: "ScrollView",
  Text: "Text",
  TextInput: "TextInput",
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
  MONO_FONT: "mono",
  MONO_PROPS: {},
  errorText: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  nativeTokens: () => ({ dark: true, borderAccent: "#333", foregroundExtraMuted: "#666", surface3: "#333" }),
  placeholderColor: () => "#888",
  useHover: () => ({ hovered: false, hoverProps: {} }),
  withAlpha: (color: string) => color,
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

async function mountComposer(options: {
  agentId?: string | null;
  agentStatus?: string;
  running?: boolean;
  isLocal?: boolean;
  compact?: boolean;
  providerEntry?: ProviderCatalogEntry;
  providers?: readonly ProviderCatalogEntry[];
  profiles?: readonly PickerAgentProfile[];
  providerControls?: { controls?: readonly ProviderOptionControl[]; options?: Record<string, unknown> } | null;
  supportsProviderSwitching?: boolean;
  stagedSwitch?: StagedProviderSwitch | null;
  onRefreshProviders?: () => Promise<{ providers?: readonly ProviderCatalogEntry[]; profiles?: readonly PickerAgentProfile[] } | void>;
  onSaveProfile?: (profile: PickerAgentProfile) => Promise<void>;
  onDeleteProfile?: (profileId: string) => Promise<void>;
  onSetOptions?: (options: Record<string, unknown>) => Promise<void>;
  onStageSwitch?: (next: StagedProviderSwitch | null) => void;
  onSwitchProvider?: (
    message: { text: string; messageId: string; images: unknown[]; attachments: unknown[]; activeTurnBehavior?: "queue" },
    target: StagedProviderSwitch,
  ) => Promise<void>;
  onDraftOverride?: (patch: ChatControlOverride) => void;
  onConfigureChat?: (patch: ChatConfigPatch) => Promise<void>;
} = {}) {
  const isLocal = options.isLocal ?? true;
  const agentId = options.agentId === undefined ? `agent-${seq}` : options.agentId;
  const onConfigureChat = options.onConfigureChat ?? vi.fn(async () => {});
  const onDraftOverride = options.onDraftOverride ?? vi.fn();
  const baseEntry = options.providerEntry ?? providerEntry;
  const providerEntryActive =
    options.stagedSwitch && options.providers
      ? options.providers.find((entry) => entry.provider === options.stagedSwitch!.provider) ?? baseEntry
      : baseEntry;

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
        status: options.agentStatus ?? "idle",
      } as never)
    : null;

  const renderComposer = (overrides: { providers?: readonly ProviderCatalogEntry[] } = {}) => (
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
      providerEntry={providerEntryActive}
      providers={overrides.providers ?? options.providers}
      profiles={options.profiles}
      providerControls={options.providerControls}
      supportsProviderSwitching={options.supportsProviderSwitching}
      stagedSwitch={options.stagedSwitch}
      onRefreshProviders={options.onRefreshProviders}
      onSaveProfile={options.onSaveProfile}
      onDeleteProfile={options.onDeleteProfile}
      onSetOptions={options.onSetOptions}
      onStageSwitch={options.onStageSwitch}
      onSwitchProvider={options.onSwitchProvider}
      onDraftOverride={onDraftOverride}
      onConfigureChat={isLocal && agentId ? onConfigureChat : undefined}
      running={options.running ?? false}
      layout={{ compact: options.compact ?? false, platform: "web" }}
      keyboardOpen={false}
      onStart={vi.fn(async () => {})}
    />
  );

  await act(async () => {
    root = create(renderComposer());
    await Promise.resolve();
  });

  const rerenderWithProviders = async (nextProviders: readonly ProviderCatalogEntry[]) => {
    await act(async () => {
      root!.update(renderComposer({ providers: nextProviders }));
      await Promise.resolve();
    });
  };

  const input = () => root!.root.findByType("TextInput" as never);
  const pressShortcut = async (key: string, mods: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; code?: string } = {}) => {
    const preventDefault = vi.fn();
    await act(async () => {
      input().props.onKeyPress({ nativeEvent: { key, ...mods }, preventDefault });
      await Promise.resolve();
    });
    return preventDefault;
  };

  return { onConfigureChat, onDraftOverride, pressShortcut, rerenderWithProviders };
}

let pickerRoot: ReactTestRenderer | undefined;

async function openRenderedPicker(onClose = vi.fn()) {
  expect(state.menuSpec?.render).toBeTypeOf("function");
  await act(async () => {
    pickerRoot = create(state.menuSpec!.render!(onClose) as never);
    await Promise.resolve();
  });
  return { picker: pickerRoot!.root, onClose };
}

afterEach(async () => {
  if (pickerRoot) await act(async () => pickerRoot!.unmount());
  pickerRoot = undefined;
  if (root) await act(async () => root!.unmount());
  root = undefined;
});

describe("Composer runtime agent controls UI & shortcuts", () => {
  it("displays live runtime model, thinking, and mode even when bot defaults differ (#54)", async () => {
    await mountComposer();
    expect(root!.root.findByProps({ accessibilityLabel: "Model: Gemini 4 Neon" }).props.disabled).toBe(false);
    expect(root!.root.findByProps({ accessibilityLabel: "Thinking: Low" }).props.disabled).toBe(false);
    expect(root!.root.findByProps({ accessibilityLabel: "Mode: Auto" }).props.disabled).toBe(false);
  });

  it("handles Shift+Tab, Mod+/, and Mod+Shift+/ via onKeyPress fallback", async () => {
    const onConfigureChat = vi.fn(async () => {});
    const { pressShortcut } = await mountComposer({ onConfigureChat });

    await pressShortcut("Tab", { shiftKey: true });
    expect(onConfigureChat).toHaveBeenCalledWith({ modeId: "plan" });

    await pressShortcut("/", { metaKey: true, shiftKey: true });
    expect(onConfigureChat).toHaveBeenCalledWith({ thinkingOptionId: "high" });

    await pressShortcut("/", { metaKey: true });
    expect(state.menuOpen).toHaveBeenCalledTimes(1);
    expect(state.menuSpec?.title).toBe("Model");
    const { picker, onClose } = await openRenderedPicker();
    const opus = picker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Opus 5.5" });
    await act(async () => {
      opus.props.onPress();
      await Promise.resolve();
    });
    expect(onConfigureChat).toHaveBeenCalledWith({ modelId: "claude-opus-5-5", thinkingOptionId: "medium" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("updates draft overrides when no active agent exists yet", async () => {
    const onDraftOverride = vi.fn();
    const onConfigureChat = vi.fn(async () => {});
    const { pressShortcut } = await mountComposer({ agentId: null, onDraftOverride, onConfigureChat });

    await pressShortcut("/", { metaKey: true });
    expect(state.menuOpen).toHaveBeenCalledTimes(1);
    const { picker, onClose } = await openRenderedPicker();
    const neon = picker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Gemini 4 Neon" });
    await act(async () => {
      neon.props.onPress();
      await Promise.resolve();
    });
    expect(onDraftOverride).toHaveBeenCalledWith({ model: "gemini-4-neon", thinkingOptionId: "high" });
    expect(onConfigureChat).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("switches providers, filters globally by search, and applies profiles on drafts while locking other providers on live chats", async () => {
    const opencode: ProviderCatalogEntry = {
      provider: "opencode",
      label: "OpenCode",
      defaultModeId: "default",
      modes: [{ id: "default", label: "Default" }],
      models: [{ id: "deepseek-v4", label: "DeepSeek V4.1", thinkingOptions: [] }],
    };
    const profiles: PickerAgentProfile[] = [
      { id: "p-antigravity", name: "Planner", provider: "antigravity", model: "claude-opus-5-5", modeId: "plan", thinkingOptionId: "medium" },
      { id: "p-opencode", name: "Fast Coding", provider: "opencode", model: "deepseek-v4", modeId: "default" },
    ];

    const onDraftOverride = vi.fn();
    const { pressShortcut } = await mountComposer({
      agentId: null,
      providers: [providerEntry, opencode],
      profiles,
      onDraftOverride,
    });
    await pressShortcut("/", { metaKey: true });
    const { picker } = await openRenderedPicker();

    // Global search finds models across providers.
    const search = picker.findByProps({ accessibilityLabel: "Search models..." });
    await act(async () => {
      search.props.onChangeText("deepseek");
      await Promise.resolve();
    });
    const deepseek = picker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "DeepSeek V4.1" });
    await act(async () => {
      deepseek.props.onPress();
      await Promise.resolve();
    });
    expect(onDraftOverride).toHaveBeenCalledWith({
      provider: "opencode",
      model: "deepseek-v4",
      thinkingOptionId: null,
      modeId: "default",
    });

    // Clear search and select a profile from Profiles tab.
    await act(async () => {
      search.props.onChangeText("");
      await Promise.resolve();
    });
    const profilesTab = picker.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Profiles" });
    await act(async () => {
      profilesTab.props.onPress();
      await Promise.resolve();
    });
    const fastCoding = picker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Fast Coding" });
    await act(async () => {
      fastCoding.props.onPress();
      await Promise.resolve();
    });
    expect(onDraftOverride).toHaveBeenLastCalledWith({
      provider: "opencode",
      model: "deepseek-v4",
      thinkingOptionId: null,
      modeId: "default",
    });

    // In live chats, other-provider profiles are disabled while same-provider profiles remain selectable.
    await act(async () => {
      pickerRoot!.unmount();
      root!.unmount();
    });
    pickerRoot = undefined;
    root = undefined;

    const onConfigureChat = vi.fn(async () => {});
    const live = await mountComposer({
      agentId: "live-1",
      providers: [providerEntry, opencode],
      profiles,
      onConfigureChat,
    });
    await live.pressShortcut("/", { metaKey: true });
    const livePicker = (await openRenderedPicker()).picker;
    await act(async () => {
      livePicker.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Profiles" }).props.onPress();
      await Promise.resolve();
    });
    expect(livePicker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Fast Coding" }).props.disabled).toBe(true);
    await act(async () => {
      livePicker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Planner" }).props.onPress();
      await Promise.resolve();
    });
    expect(onConfigureChat).toHaveBeenCalledWith({
      modelId: "claude-opus-5-5",
      thinkingOptionId: "medium",
      modeId: "plan",
    });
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

  it("stages cross-provider profiles on idle and closed chats when providerSwitching is enabled and delivers via switchProvider", async () => {
    const opencode: ProviderCatalogEntry = {
      provider: "opencode",
      label: "OpenCode",
      defaultModeId: "default",
      modes: [{ id: "default", label: "Default" }],
      models: [{ id: "deepseek-v4", label: "DeepSeek V4.1", thinkingOptions: [{ id: "low", label: "Low" }] }],
    };
    const profiles: PickerAgentProfile[] = [
      { id: "p-opencode", name: "Fast Coding", provider: "opencode", model: "deepseek-v4", modeId: "default", thinkingOptionId: "low" },
    ];
    const onStageSwitch = vi.fn();
    const onSwitchProvider = vi.fn(async () => {});
    const onConfigureChat = vi.fn(async () => {});

    // A dormant local chat (status: "closed", archivedAt: null) keeps both same-provider models and cross-provider profiles editable.
    const closed = await mountComposer({
      agentId: "closed-1",
      agentStatus: "closed",
      providers: [providerEntry, opencode],
      profiles,
      supportsProviderSwitching: true,
      onConfigureChat,
      onStageSwitch,
      onSwitchProvider,
    });
    await closed.pressShortcut("/", { metaKey: true });
    const closedPicker = (await openRenderedPicker()).picker;
    const opusOnClosed = closedPicker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Opus 5.5" });
    expect(opusOnClosed.props.disabled).toBe(false);
    await act(async () => {
      opusOnClosed.props.onPress();
      await Promise.resolve();
    });
    expect(onConfigureChat).toHaveBeenCalledWith({ modelId: "claude-opus-5-5", thinkingOptionId: "medium" });

    await act(async () => {
      closedPicker.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Profiles" }).props.onPress();
      await Promise.resolve();
    });
    const fastCoding = closedPicker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Fast Coding" });
    expect(fastCoding.props.disabled).toBe(false);
    await act(async () => {
      fastCoding.props.onPress();
      await Promise.resolve();
    });
    expect(onStageSwitch).toHaveBeenCalledWith({
      provider: "opencode",
      model: "deepseek-v4",
      thinkingOptionId: "low",
      modeId: "default",
    });

    // When a staged switch is active, composer shows the notice banner and submits via onSwitchProvider.
    await act(async () => {
      pickerRoot!.unmount();
      root!.unmount();
    });
    pickerRoot = undefined;
    root = undefined;

    await mountComposer({
      agentId: "idle-1",
      agentStatus: "idle",
      providers: [providerEntry, opencode],
      profiles,
      supportsProviderSwitching: true,
      stagedSwitch: { provider: "opencode", model: "deepseek-v4", thinkingOptionId: "low", modeId: "default" },
      onStageSwitch,
      onSwitchProvider,
    });
    expect(root!.root.findByProps({ accessibilityLabel: "Model: DeepSeek V4.1" })).toBeDefined();
    expect(root!.root.findByProps({ accessibilityLabel: "Cancel switch" })).toBeDefined();

    const input = root!.root.findByType("TextInput" as never);
    await act(async () => {
      input.props.onChangeText("continue on opencode");
      await Promise.resolve();
    });
    await act(async () => {
      input.props.onKeyPress({ nativeEvent: { key: "Enter" }, preventDefault: vi.fn() });
      await Promise.resolve();
    });
    expect(onSwitchProvider).toHaveBeenCalledWith(
      expect.objectContaining({ text: "continue on opencode" }),
      { provider: "opencode", model: "deepseek-v4", thinkingOptionId: "low", modeId: "default" },
    );
  });

  it("navigates models with ArrowDown/ArrowUp/Enter and refreshes provider catalogs in-place", async () => {
    const onConfigureChat = vi.fn(async () => {});
    const updatedOpus: ProviderCatalogEntry = {
      ...providerEntry,
      models: [
        ...(providerEntry.models ?? []),
        { id: "gemini-4-ultra", label: "Gemini 4 Ultra", thinkingOptions: [] },
      ],
    };
    const onRefreshProviders = vi.fn(async () => ({ providers: [updatedOpus] }));

    const mounted = await mountComposer({
      agentId: "live-nav",
      providers: [providerEntry],
      onRefreshProviders,
      onConfigureChat,
    });
    await mounted.pressShortcut("/", { metaKey: true });
    const { picker, onClose } = await openRenderedPicker();

    const searchInput = picker.findByProps({ accessibilityLabel: "Search models..." });
    await act(async () => {
      searchInput.props.onKeyPress({ nativeEvent: { key: "ArrowDown" }, preventDefault: vi.fn() });
      await Promise.resolve();
    });
    await act(async () => {
      searchInput.props.onKeyPress({ nativeEvent: { key: "Enter" }, preventDefault: vi.fn() });
      await Promise.resolve();
    });
    expect(onConfigureChat).toHaveBeenCalledWith({ modelId: "claude-opus-5-5", thinkingOptionId: "medium" });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Refresh updates the open picker list immediately without closing.
    onConfigureChat.mockClear();
    await act(async () => {
      picker.findByProps({ accessibilityRole: "button", accessibilityLabel: "Refresh models" }).props.onPress();
      await Promise.resolve();
    });
    expect(onRefreshProviders).toHaveBeenCalledTimes(1);
    const ultra = picker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Gemini 4 Ultra" });
    await act(async () => {
      ultra.props.onPress();
      await Promise.resolve();
    });
    expect(onConfigureChat).toHaveBeenCalledWith({ modelId: "gemini-4-ultra" });

    // Refresh failures toast the error cleanly without throwing an unhandled rejection.
    onRefreshProviders.mockRejectedValueOnce(new Error("daemon unreachable"));
    await act(async () => {
      picker.findByProps({ accessibilityRole: "button", accessibilityLabel: "Refresh models" }).props.onPress();
      await Promise.resolve();
    });
    expect(state.toastError).toHaveBeenCalledWith("daemon unreachable");
  });

  it("consumes rapid Shift+Tab presses without losing focus and skips unattended modes while running", async () => {
    let resolveFirst!: () => void;
    const firstPending = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });
    const onConfigureChat = vi
      .fn<(patch: ChatConfigPatch) => Promise<void>>()
      .mockImplementationOnce(() => firstPending)
      .mockResolvedValue(undefined);

    const runningEntry: ProviderCatalogEntry = {
      ...providerEntry,
      modes: [
        { id: "default", label: "Default" },
        { id: "auto", label: "Auto", isUnattended: false },
        { id: "plan", label: "Plan" },
        { id: "full-access", label: "Full access", isUnattended: true, colorTier: "dangerous" },
      ],
    };

    const { pressShortcut } = await mountComposer({
      agentStatus: "running",
      running: true,
      providerEntry: runningEntry,
      onConfigureChat,
    });

    // Starts at Auto: press 1 -> Plan, press 2 while RPC #1 is still pending -> skips full-access -> Default!
    const pd1 = await pressShortcut("Tab", { shiftKey: true });
    expect(pd1).toHaveBeenCalledTimes(1);
    expect(root!.root.findByProps({ accessibilityLabel: "Mode: Plan" })).toBeTruthy();

    const pd2 = await pressShortcut("Tab", { shiftKey: true });
    expect(pd2).toHaveBeenCalledTimes(1);
    expect(root!.root.findByProps({ accessibilityLabel: "Mode: Default" })).toBeTruthy();

    expect(onConfigureChat).toHaveBeenCalledTimes(1);
    expect(onConfigureChat).toHaveBeenNthCalledWith(1, { modeId: "plan" });

    await act(async () => {
      resolveFirst();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onConfigureChat).toHaveBeenCalledTimes(2);
    expect(onConfigureChat).toHaveBeenNthCalledWith(2, { modeId: "default" });
  });

  it("toggles provider options on drafts and opens profile creation/edit modals from the picker", async () => {
    const onDraftOverride = vi.fn();
    const onSaveProfile = vi.fn(async () => {});
    const onDeleteProfile = vi.fn(async () => {});
    const controls: ProviderOptionControl[] = [
      { type: "toggle", key: "fast_mode", label: "Fast mode", defaultValue: false },
    ];
    const profiles: PickerAgentProfile[] = [
      { id: "p1", name: "Planner", provider: "antigravity", model: "claude-opus-5-5" },
    ];

    const mounted = await mountComposer({
      agentId: null,
      providers: [providerEntry],
      profiles,
      providerControls: { controls, options: { fast_mode: false } },
      onDraftOverride,
      onSaveProfile,
      onDeleteProfile,
    });

    const toggleBtn = root!.root.findByProps({ accessibilityRole: "button", accessibilityLabel: "Fast mode" });
    await act(async () => {
      toggleBtn.props.onPress();
      await Promise.resolve();
    });
    expect(onDraftOverride).toHaveBeenCalledWith({ options: { fast_mode: true } });

    await mounted.pressShortcut("/", { metaKey: true });
    const { picker } = await openRenderedPicker();
    await act(async () => {
      picker.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Profiles" }).props.onPress();
      await Promise.resolve();
    });
    await act(async () => {
      picker.findByProps({ accessibilityRole: "button", accessibilityLabel: "New profile" }).props.onPress();
      await Promise.resolve();
    });

    const nameInput = root!.root.findByProps({ accessibilityLabel: "Profile name" });
    await act(async () => {
      nameInput.props.onChangeText("Speedy");
      await Promise.resolve();
    });
    await act(async () => {
      root!.root.findByProps({ accessibilityRole: "button", accessibilityLabel: "Save profile" }).props.onPress();
      await Promise.resolve();
    });
    expect(onSaveProfile).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Speedy", provider: "antigravity" }),
    );
  });

  it("applies profile options on live chats and preserves typed modal edits across provider refetches", async () => {
    const onConfigureChat = vi.fn(async () => {});
    const onSetOptions = vi.fn(async () => {});
    const onSaveProfile = vi.fn(async () => {});
    const profiles: PickerAgentProfile[] = [
      {
        id: "p-fast",
        name: "Fast Planner",
        provider: "antigravity",
        model: "claude-opus-5-5",
        modeId: "plan",
        thinkingOptionId: "medium",
        options: { fast_mode: true },
      },
    ];

    const opencodeEntry: ProviderCatalogEntry = {
      provider: "opencode",
      label: "OpenCode",
      defaultModeId: "default",
      modes: [{ id: "default", label: "Default" }],
      models: [{ id: "deepseek-v4", label: "DeepSeek V4", isDefault: true }],
    };

    const mounted = await mountComposer({
      providers: [providerEntry, opencodeEntry],
      profiles,
      onConfigureChat,
      onSetOptions,
      onSaveProfile,
    });

    await mounted.pressShortcut("/", { metaKey: true });
    const { picker } = await openRenderedPicker();
    await act(async () => {
      picker.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Profiles" }).props.onPress();
      await Promise.resolve();
    });
    await act(async () => {
      picker.findByProps({ accessibilityRole: "menuitem", accessibilityLabel: "Fast Planner" }).props.onPress();
      await Promise.resolve();
    });

    expect(onConfigureChat).toHaveBeenCalledWith({
      modelId: "claude-opus-5-5",
      thinkingOptionId: "medium",
      modeId: "plan",
    });
    expect(onSetOptions).toHaveBeenCalledWith({ fast_mode: true });

    // Reopen picker -> edit existing profile -> type a new name -> parent re-renders with new providers array ref.
    await mounted.pressShortcut("/", { metaKey: true });
    const { picker: picker2 } = await openRenderedPicker();
    await act(async () => {
      picker2.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Profiles" }).props.onPress();
      await Promise.resolve();
    });
    await act(async () => {
      picker2.findByProps({ accessibilityRole: "button", accessibilityLabel: "Edit profile: Fast Planner" }).props.onPress();
      await Promise.resolve();
    });

    const nameInput = root!.root.findByProps({ accessibilityLabel: "Profile name" });
    await act(async () => {
      nameInput.props.onChangeText("Edited Cross-Provider");
      await Promise.resolve();
    });

    // Change provider in modal; typed name should survive and stale antigravity options should be cleared on save.
    const selectRows = root!.root.findAllByProps({ label: "Provider" });
    await act(async () => {
      selectRows[0]!.props.onValueChange("opencode");
      await Promise.resolve();
    });

    // Re-render Composer with a fresh providers array reference (simulating background useProviders refetch).
    await mounted.rerenderWithProviders([{ ...providerEntry }, { ...opencodeEntry }]);

    await act(async () => {
      root!.root.findByProps({ accessibilityRole: "button", accessibilityLabel: "Save profile" }).props.onPress();
      await Promise.resolve();
    });

    expect(onSaveProfile).toHaveBeenCalledWith({
      id: "p-fast",
      name: "Edited Cross-Provider",
      provider: "opencode",
      model: null,
      thinkingOptionId: null,
      modeId: null,
    });
  });
});
