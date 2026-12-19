import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { Splash } from "../client/Splash";
import { DeviceStore } from "../client/device-store";

vi.mock("@getpaseo/plugin/client/ui", () => ({
  ExternalLink: "ExternalLink",
  Icon: "Icon",
}));
vi.mock("../client/Avatar", () => ({
  PixelSprite: "PixelSprite",
}));
vi.mock("react-native", async () => {
  const React = await import("react");
  const Pressable = ({ children, style, ...rest }: Record<string, unknown>) =>
    React.createElement("Pressable", { ...rest, style: typeof style === "function" ? style({ pressed: false }) : style }, children as React.ReactNode);
  return {
    Alert: { alert: vi.fn() },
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
