import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientSlashCommandKind, SendBehavior } from "../client/chat/composer/logic";
import type { BotHost } from "../client/data";
import { Composer } from "../client/chat/Composer";
import { makeBot } from "./helpers";
import { learnPrompt } from "../shared/skills";

const state = vi.hoisted(() => ({
  sendBehavior: "steer" as SendBehavior,
  paseo: {},
  toastError: vi.fn(),
  menu: vi.fn(),
  agentChat: undefined as (() => null) | undefined,
  providerCommands: [] as { name: string; description: string; argumentHint: string; kind?: "command" | "skill" }[],
}));

vi.mock("@getpaseo/plugin/client", () => ({
  usePaseo: () => state.paseo,
  useRpc: () => vi.fn(),
  useSettings: () => ({ status: "ready", values: {} }),
}));

vi.mock("@getpaseo/plugin/client/ui", async () => {
  const React = await import("react");
  return {
    get AgentChat() { return state.agentChat; },
    Icon: "Icon",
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
  measureAnchor: vi.fn(async () => ({ x: 1, y: 1, width: 28, height: 28 })),
  useMenu: () => ({ open: state.menu }),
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

let root: ReactTestRenderer | undefined;
let chatSeq = 0;

beforeEach(() => {
  vi.clearAllMocks();
  state.sendBehavior = "steer";
  state.paseo = {};
  state.providerCommands = [];
  state.agentChat = undefined;
  chatSeq += 1;
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
});

async function mountComposer(options: {
  onActivity?(): void;
  platform?: "ios" | "android" | "web";
  onAttachNative?(): void;
  onOpenInPaseo?(): void;
  agentId?: string | null;
  running?: boolean;
  onStart?: () => Promise<void>;
  onClientCommand?: (kind: ClientSlashCommandKind) => void | Promise<void>;
} = {}) {
  const sendMock = vi.fn(async () => {});
  const agentId = options.agentId === undefined ? `agent-${chatSeq}` : options.agentId;
  const onStart = options.onStart ?? vi.fn(async () => {});
  const onClientCommand =
    "onClientCommand" in options ? options.onClientCommand : vi.fn(async (_kind: ClientSlashCommandKind) => {});

  const host = {
    key: `host-${chatSeq}`,
    id: `host-${chatSeq}`,
    label: "Local",
    isLocal: true,
    online: true,
    api: {
      agents: {
        ref: () => ({
          send: sendMock,
          commands: async () => ({ commands: state.providerCommands, error: null }),
        }),
      },
    },
  } as unknown as BotHost;

  await act(async () => {
    root = create(
      <Composer
        onActivity={options.onActivity}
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
        bot={makeBot()}
        host={host}
        agentId={agentId}
        running={options.running ?? false}
        layout={{ compact: false, platform: options.platform ?? "web" }}
        onAttachNative={options.onAttachNative}
        onOpenInPaseo={options.onOpenInPaseo}
        keyboardOpen={false}
        onStart={onStart}
        onClientCommand={onClientCommand}
      />,
    );
    await Promise.resolve();
  });

  const input = () => root!.root.findByType("TextInput" as never);
  const typeText = async (value: string) => {
    await act(async () => {
      input().props.onChangeText(value);
      await Promise.resolve();
    });
  };
  const pressKey = async (key: string) => {
    await act(async () => {
      input().props.onKeyPress({ nativeEvent: { key }, preventDefault: vi.fn() });
      await Promise.resolve();
    });
  };

  const moveCaret = async (end: number) => {
    await act(async () => {
      input().props.onSelectionChange({ nativeEvent: { selection: { start: end, end } } });
      await Promise.resolve();
    });
  };

  return { sendMock, onStart, onClientCommand, input, typeText, pressKey, moveCaret };
}

it("reports composer focus and text changes as activity", async () => {
  const onActivity = vi.fn();
  const { input, typeText } = await mountComposer({ onActivity });
  act(() => { input().props.onFocus(); });
  expect(onActivity).toHaveBeenCalledTimes(1);
  await typeText("hello");
  expect(onActivity).toHaveBeenCalledTimes(2);
});

describe("Composer built-in client slash commands", () => {
  it("executes /clear immediately from CommandMenu without calling agent.send()", async () => {
    const { sendMock, onClientCommand, input, typeText } = await mountComposer();

    await typeText("/clear");
    const clearItem = root!.root.findByProps({ accessibilityLabel: "/clear" });
    await act(async () => {
      clearItem.props.onPress();
      await Promise.resolve();
    });

    expect(onClientCommand).toHaveBeenCalledTimes(1);
    expect(onClientCommand).toHaveBeenCalledWith("replace-agent-with-draft");
    expect(sendMock).not.toHaveBeenCalled();
    expect(input().props.value).toBe("");
  });

  it("intercepts /new on Enter even when menu is dismissed and agent is running in queue mode", async () => {
    state.sendBehavior = "queue";
    const { sendMock, onClientCommand, typeText, pressKey } = await mountComposer({ running: true });

    await typeText("/new");
    await pressKey("Escape");
    await pressKey("Enter");

    expect(onClientCommand).toHaveBeenCalledTimes(1);
    expect(onClientCommand).toHaveBeenCalledWith("replace-agent-with-draft");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each(["/exit", "/quit", "/q"])("submitting %s runs archive-agent without calling agent.send()", async (cmd) => {
    const { sendMock, onClientCommand, typeText, pressKey } = await mountComposer();

    await typeText(cmd);
    await pressKey("Escape");
    await pressKey("Enter");

    expect(onClientCommand).toHaveBeenCalledTimes(1);
    expect(onClientCommand).toHaveBeenCalledWith("archive-agent");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("forwards /clear to onStart in a draft chat (agentId: null)", async () => {
    const onStart = vi.fn(async () => {});
    const onClientCommand = vi.fn(async () => {});
    const { sendMock, typeText, pressKey } = await mountComposer({
      agentId: null,
      onStart,
      onClientCommand,
    });

    await typeText("/clear");
    await pressKey("Enter");

    expect(onClientCommand).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ text: "/clear" }));
  });

  it("shows an inline alert and recovers if onClientCommand rejects", async () => {
    const onClientCommand = vi.fn(async () => {
      throw new Error("archive failed");
    });
    const { typeText, pressKey } = await mountComposer({ onClientCommand });

    await typeText("/clear");
    await pressKey("Enter");

    const alert = root!.root.findByProps({ accessibilityRole: "alert" });
    expect(alert.props.children).toBe("archive failed");

    // Composer clears processing in finally, so a subsequent command can run.
    await typeText("/exit");
    await pressKey("Enter");
    expect(onClientCommand).toHaveBeenCalledTimes(2);
  });

  it("runs synchronous optimistic onClientCommand immediately without entering a loading state and surfaces sync errors", async () => {
    let fail = true;
    const onClientCommand = vi.fn(() => {
      if (fail) throw new Error("This host is offline");
    });
    const { typeText, pressKey } = await mountComposer({ onClientCommand });

    await typeText("/clear");
    await pressKey("Enter");

    const alert = root!.root.findByProps({ accessibilityRole: "alert" });
    expect(alert.props.children).toBe("This host is offline");

    fail = false;
    await typeText("/clear");
    await pressKey("Enter");
    expect(onClientCommand).toHaveBeenCalledTimes(2);
    expect(root!.root.findAllByProps({ accessibilityRole: "alert" })).toHaveLength(0);
    expect(root!.root.findAllByProps({ accessibilityLabel: "Canceling agent" })).toHaveLength(0);
  });
});

describe("Composer inline skill slash commands", () => {
  const menuItems = () =>
    root!.root.findAll((node) => typeof node.props.accessibilityLabel === "string" && node.props.accessibilityLabel.startsWith("/") && typeof node.props.onPress === "function")
      .map((node) => node.props.accessibilityLabel as string);

  beforeEach(() => {
    state.providerCommands = [
      { name: "review", description: "Review", argumentHint: "", kind: "skill" },
      { name: "compact", description: "Compact", argumentHint: "", kind: "skill" },
      { name: "cost", description: "Cost", argumentHint: "", kind: "command" },
    ];
  });

  it("keeps client, plugin and provider commands at the start of the draft", async () => {
    const { typeText } = await mountComposer();

    await typeText("/");

    expect(menuItems()).toEqual(expect.arrayContaining(["/clear", "/exit", "/learn", "/review", "/compact", "/cost"]));
  });

  it("keeps /learn working in the dedicated Bots composer even when the provider also offers it", async () => {
    state.providerCommands.push({ name: "learn", description: "Provider learning", argumentHint: "[focus]", kind: "command" });
    const { sendMock, typeText, pressKey } = await mountComposer();

    await typeText("/learn focus on tests");
    await pressKey("Escape");
    await pressKey("Enter");

    expect(sendMock).toHaveBeenCalledExactlyOnceWith(learnPrompt("focus on tests"), expect.any(Object));
  });

  it("completes a second skill after the first and replaces only the new /word", async () => {
    const { input, typeText, pressKey } = await mountComposer();

    await typeText("/review /co");
    expect(menuItems()).toEqual(["/compact"]);

    await pressKey("Enter");
    expect(input().props.value).toBe("/review /compact ");
  });

  it("completes a skill typed mid-sentence and keeps the text around it", async () => {
    const { input, typeText, moveCaret, pressKey } = await mountComposer();

    await typeText("fix this /re please");
    await moveCaret("fix this /re".length);
    expect(menuItems()).toEqual(["/review"]);

    await pressKey("Tab");
    expect(input().props.value).toBe("fix this /review please");
  });

  it("offers only provider skills inline, never client or plugin commands", async () => {
    const { typeText } = await mountComposer();

    await typeText("hello /");

    expect(menuItems()).toEqual(["/compact", "/review"]);
  });

  it("stays closed inline when no skill matches, so paths typed mid-sentence don't open an empty menu", async () => {
    const { typeText } = await mountComposer();

    await typeText("look in /tmp");

    expect(menuItems()).toEqual([]);
    expect(root!.root.findAll((node) => node.props.children === "No results found.")).toHaveLength(0);
  });
});

it.each([
  { agentId: "chat", supported: true, platform: "android" },
  { agentId: "chat", supported: false, platform: "ios" },
  { agentId: null, supported: true, platform: "ios" },
  { agentId: null, supported: false, platform: "android" },
] as const)("routes mobile attachments for $agentId on $platform (AgentChat: $supported)", async ({ agentId, supported, platform }) => {
  const onAttachNative = vi.fn();
  const onOpenInPaseo = vi.fn();
  state.agentChat = supported ? () => null : undefined;
  await mountComposer({ platform, agentId, onAttachNative, onOpenInPaseo });
  await act(async () => root!.root.findByProps({ accessibilityLabel: "Add attachment" }).props.onPress());
  const entry = state.menu.mock.calls.at(-1)![0].entries.find((item: { label: string }) => item.label === "Attach in Paseo chat…");
  expect(entry.icon).toBe(supported ? "Paperclip" : "ExternalLink");
  entry.onSelect();
  expect(onAttachNative).toHaveBeenCalledTimes(supported ? 1 : 0);
  expect(onOpenInPaseo).toHaveBeenCalledTimes(supported ? 0 : 1);
});

async function attachmentMenu(platform: "ios" | "web", agentId: string | null, onOpenInPaseo?: () => void) {
  await mountComposer({ platform, agentId, onOpenInPaseo });
  await act(async () => root!.root.findByProps({ accessibilityLabel: "Add attachment" }).props.onPress());
  return state.menu.mock.calls.at(-1)![0].entries as { label: string; onSelect(): void }[];
}

it("offers only Paste text in a mobile draft without an attachment callback", async () => {
  const entries = await attachmentMenu("ios", null);
  expect(entries.map((item) => item.label)).toEqual(["Paste text"]);
});

it.each([null, "chat"])("keeps Paseo attachment navigation out of web chats (%s)", async (agentId) => {
  const entries = await attachmentMenu("web", agentId, vi.fn());
  expect(entries.map((item) => item.label)).not.toContain("Attach in Paseo chat…");
});
