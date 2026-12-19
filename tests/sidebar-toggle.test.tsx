import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { PluginOpenScreenInput, PluginScreenProps } from "@getpaseo/plugin/client";
import { describe, expect, it, vi } from "vitest";
import { BotsSurface } from "../client/BotsSurface";
import { Splash } from "../client/Splash";
import { DeviceStore } from "../client/device-store";
import type { MenuSpec } from "../client/ui/Menu";
import { makeBot } from "./helpers";

const device = new DeviceStore();
const bot = makeBot({ cwd: "/work" });
const menu = vi.fn<(spec: MenuSpec) => void>();
const host = { key: "local", isLocal: true, online: true, api: {} };

vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: () => async () => ({ systemPrompt: "" }),
  useSettings: () => ({ status: "ready", values: { bots: [bot], history: [] } }),
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({
  AgentChat: () => null,
  useToast: () => ({ error: vi.fn() }),
  ExternalLink: "ExternalLink",
  Icon: "Icon",
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ getQueryData: () => [{ workspaceId: "workspace" }], invalidateQueries: vi.fn() }),
}));
vi.mock("../shared/chat", async (load) => ({
  ...await load<typeof import("../shared/chat")>(),
  startBotChat: async () => "created",
}));
vi.mock("../client/data", () => ({
  useBotHost: () => host,
  useHostResolver: () => () => host,
  useProviders: () => ({}),
  useChatSubagents: () => ({}),
  useChatInvalidation: vi.fn(),
}));
vi.mock("../client/chat/composer/storage", () => ({ useDeviceStorage: () => device }));
vi.mock("../client/keyboard", () => ({ useKeyboardHeight: () => 280 }));
vi.mock("../client/useSurfaceVisibility", () => ({ useSurfaceVisibility: () => ({ visible: true, isVisible: () => true }) }));
vi.mock("../client/useChat", () => ({ useChat: () => ({ entries: [], agent: null }) }));
vi.mock("../client/typography", () => ({ useTypeScale: () => 0, ui: (size: number) => size }));
vi.mock("../client/ui/Menu", () => ({
  MenuProvider: "MenuProvider",
  measureAnchor: async () => ({ x: 0, y: 0, width: 32, height: 32 }),
  useMenu: () => ({ open: menu }),
}));
vi.mock("../client/BotSidebar", () => ({ BotSidebar: "BotSidebar" }));
vi.mock("../client/chat/Composer", () => ({ Composer: "Composer" }));
vi.mock("../client/chat/Stream", () => ({ ChatStream: "ChatStream" }));
vi.mock("../client/panel/BotPanel", () => ({ BotPanel: "BotPanel", botSectionTitle: () => null }));
vi.mock("../client/library/LibraryView", () => ({ LibraryView: "LibraryView" }));
vi.mock("../client/teams/TeamMap", () => ({ TeamMap: "TeamMap" }));
vi.mock("../client/teams/TeamTabs", () => ({ TeamTabsRow: "TeamTabsRow", TeamTabSwitcher: "TeamTabSwitcher" }));
vi.mock("../client/Avatar", () => ({
  Avatar: "Avatar",
  AvatarTheme: "AvatarTheme",
  PixelSprite: "PixelSprite",
}));
vi.mock("react-native", async () => {
  const React = await import("react");
  const Pressable = ({ children, style, ...rest }: Record<string, unknown>) =>
    React.createElement("Pressable", { ...rest, style: typeof style === "function" ? style({ pressed: false }) : style }, children as React.ReactNode);
  return {
    Alert: { alert: vi.fn() },
    Dimensions: { get: () => ({ width: 1000 }) },
    Platform: { OS: "web", select: (map: Record<string, unknown>) => map.web ?? map.default },
    Pressable,
    Text: "Text",
    View: "View",
  };
});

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

describe("chat header", () => {
  let revision = 0;
  const mount = async (compact: boolean) => {
    device.update({ status: "ready", revision: String(++revision), values: { items: {} }, save: async () => true, reload: async () => {} });
    const navigation = { openAgent: vi.fn(), openWorkspace: vi.fn() };
    const openScreen = vi.fn<(input: PluginOpenScreenInput) => void>();
    const props = {
      theme: { colors }, host: { id: host.key, label: "Local" }, layout: { compact, platform: "android" },
      params: { botId: bot.id, ...(compact ? { draftId: "draft" } : { chatId: "existing", panel: "open" }) },
      navigation,
    } as unknown as PluginScreenProps;
    let root!: ReactTestRenderer;
    await act(async () => { root = create(<BotsSurface {...props} screen="bot-chat" openScreen={openScreen} />); });
    if (!compact) {
      await act(async () => root.root.findByType("View" as never).props.onLayout({ nativeEvent: { layout: { width: 1000 } } }));
    }
    const press = async (label: string) => {
      await act(async () => root.root.findByProps({ accessibilityLabel: label }).props.onPress());
    };
    const header = async () => {
      await press("Bot actions");
      return menu.mock.calls.at(-1)![0].entries;
    };
    const choose = async (label: string) => {
      const entry = (await header()).find((item) => item.kind !== "separator" && item.label === label);
      if (!entry || entry.kind === "separator") throw new Error(`Missing menu action: ${label}`);
      await act(async () => { await entry.onSelect(); });
    };
    return { root, props, navigation, openScreen, press, header, choose };
  };

  it("keeps bot actions clean, embeds temporary attach chat with a 1-tap return bar, and shifts only side columns", async () => {
    const { root, navigation, press, header, choose } = await mount(false);
    const padding = () => root.root.find((node) => node.props.collapsable === false && node.props.style?.paddingBottom !== undefined).props.style.paddingBottom;
    expect(padding()).toBe(280);
    // Header menu stays pure Bot actions with no extra Paseo chat toggles.
    expect((await header()).slice(0, 2)).toMatchObject([
      { label: "Open bot settings", icon: "Settings" },
      { label: "Open in Paseo", icon: "ExternalLink" },
    ]);
    await choose("Open in Paseo");
    expect(navigation.openWorkspace).toHaveBeenCalledWith({ workspaceId: "workspace", serverId: host.key });

    // Mobile "+" attach embeds AgentChat inside Bots without navigating away.
    await act(async () => { root.root.findByType("Composer" as never).props.onAttachNative(); });
    expect(navigation.openAgent).not.toHaveBeenCalled();
    expect(root.root.findByProps({ testID: "bots-paseo-chat" }).props.agentId).toBe("existing");
    expect(root.root.findByProps({ testID: "bots-temporary-native-bar" })).toBeTruthy();
    expect(padding()).toBe(0);
    expect(root.root.findByProps({ testID: "bots-sidebar-column" }).props.style.paddingBottom).toBe(280);
    expect(root.root.findByType("BotPanel" as never).parent!.props.style.paddingBottom).toBe(280);
    await press("Hide bots sidebar");
    expect(root.root.findByProps({ testID: "bots-sidebar-column" }).props.style.display).toBe("none");
    await press("Show bots sidebar");

    // 1-tap return bar restores the custom Bots chat and root keyboard padding.
    await press("Back to Bots chat");
    expect(padding()).toBe(280);
    expect(root.root.findByType("Composer" as never).props.agentId).toBe("existing");
    expect(root.root.findAllByProps({ testID: "bots-temporary-native-bar" })).toHaveLength(0);

    // Device-wide native chat (from Bot list options) omits the temporary attachment return bar.
    const toggleDisplayNativeChat = async () => {
      await act(async () => { root.root.findByType("BotSidebar" as never).props.onDisplayMenu({ x: 0, y: 0, width: 32, height: 32 }); });
      const entry = menu.mock.calls.at(-1)![0].entries.find((item) => item.kind !== "separator" && item.label === "Use Paseo chat on this device");
      if (!entry || entry.kind === "separator") throw new Error("Missing display nativeChat toggle");
      await act(async () => { await entry.onSelect(); });
    };
    await toggleDisplayNativeChat();
    expect(root.root.findByProps({ testID: "bots-paseo-chat" }).props.agentId).toBe("existing");
    expect(root.root.findAllByProps({ testID: "bots-temporary-native-bar" })).toHaveLength(0);
    expect(padding()).toBe(0);
    await toggleDisplayNativeChat();
    expect(root.root.findByType("Composer" as never).props.agentId).toBe("existing");
    act(() => root.unmount());
  });

  it("embeds a newly created draft chat via composer attach with a 1-tap return bar on its compact route", async () => {
    const { root, props, navigation, openScreen, header, press } = await mount(true);
    const labels = (await header()).flatMap((item) => (item.kind === "separator" ? [] : [item.label]));
    expect(labels[0]).toBe("Open bot settings");
    expect(labels).not.toContain("View in Paseo chat");
    expect(labels).not.toContain("Use Paseo chat on this device");
    await act(async () => { await root.root.findByType("Composer" as never).props.onAttachNative(); });
    const { params } = openScreen.mock.calls.at(-1)![0];
    await act(async () => {
      root.update(<BotsSurface key="created" {...props} screen="bot-chat" params={params!} openScreen={openScreen} />);
    });
    expect(root.root.findByProps({ testID: "bots-paseo-chat" }).props.agentId).toBe("created");
    expect(root.root.findByProps({ testID: "bots-temporary-native-bar" })).toBeTruthy();
    expect(navigation.openAgent).not.toHaveBeenCalled();
    await press("Back to Bots chat");
    expect(root.root.findByType("Composer" as never).props.agentId).toBe("created");
    act(() => root.unmount());
  });
});

describe("Splash sidebar toggle", () => {
  it("renders PanelLeft toggle when onToggleSidebar is provided and reflects expanded state", () => {
    const onToggle = vi.fn();
    let root!: ReactTestRenderer;

    act(() => {
      root = create(<Splash colors={colors} sidebarOpen={false} onToggleSidebar={onToggle} />);
    });
    const collapsedBtn = root.root.findByType("Pressable" as never);
    expect(collapsedBtn.props.accessibilityLabel).toBe("Show bots sidebar");
    expect(collapsedBtn.props.accessibilityState).toEqual({ expanded: false });
    expect(collapsedBtn.findByType("Icon" as never).props.name).toBe("PanelLeft");
    act(() => collapsedBtn.props.onPress());
    expect(onToggle).toHaveBeenCalledTimes(1);

    act(() => {
      root.update(<Splash colors={colors} sidebarOpen={true} onToggleSidebar={onToggle} />);
    });
    const openBtn = root.root.findByType("Pressable" as never);
    expect(openBtn.props.accessibilityLabel).toBe("Hide bots sidebar");
    expect(openBtn.props.accessibilityState).toEqual({ expanded: true });
  });

  it("omits the toggle button when onToggleSidebar is undefined (mobile splash)", () => {
    let root!: ReactTestRenderer;
    act(() => {
      root = create(<Splash colors={colors} />);
    });
    expect(root.root.findAllByType("Pressable" as never)).toHaveLength(0);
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
