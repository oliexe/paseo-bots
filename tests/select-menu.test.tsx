import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computePopoverLayout, MenuProvider, useMenu, type MenuSpec } from "../client/ui/Menu";
import { SelectRow } from "../client/ui/Select";

let windowWidth = 1024;

vi.mock("@getpaseo/plugin/client/ui", () => ({
  Icon: "Icon",
  ScrollView: "ScrollView",
  SettingsRow: "SettingsRow",
  Modal: Object.assign(
    ({ title, open, onOpenChange, children }: { title: string; open: boolean; onOpenChange(open: boolean): void; children: import("react").ReactNode }) =>
      open ? { $$typeof: Symbol.for("react.transitional.element"), type: "ModalHost", key: null, props: { title, open, onOpenChange, children } } : null,
    { Content: "ModalContent" },
  ),
}));

vi.mock("react-native", async () => {
  const React = await import("react");
  const measured = new WeakMap<object, { x: number; y: number; width: number; height: number }>();
  const makeView = (name: string) =>
    React.forwardRef(({ children, style, ...rest }: Record<string, unknown>, ref: unknown) => {
      const handle = React.useMemo(() => {
        const node = {
          measureInWindow(cb: (x: number, y: number, width: number, height: number) => void) {
            const rect = measured.get(node) ?? { x: 0, y: 0, width: 1000, height: 700 };
            cb(rect.x, rect.y, rect.width, rect.height);
          },
        };
        if (rest["data-rect"] && typeof rest["data-rect"] === "object") {
          measured.set(node, rest["data-rect"] as { x: number; y: number; width: number; height: number });
        }
        return node;
      }, [rest["data-rect"]]);
      React.useImperativeHandle(ref as React.Ref<unknown>, () => handle, [handle]);
      const resolvedStyle = typeof style === "function" ? style({ pressed: false }) : style;
      return React.createElement(name, { ...rest, style: resolvedStyle }, children as React.ReactNode);
    });
  return {
    ActivityIndicator: "ActivityIndicator",
    Platform: { OS: "web", select: (map: Record<string, unknown>) => map.web ?? map.default },
    Pressable: makeView("Pressable"),
    Text: "Text",
    View: makeView("View"),
    useWindowDimensions: () => ({ width: windowWidth, height: 700 }),
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = {
  surface0: "#111111",
  surface1: "#1a1a1a",
  surface2: "#262626",
  foreground: "#ffffff",
  foregroundMuted: "#999999",
  border: "#333333",
  accent: "#3b82f6",
  accentForeground: "#ffffff",
  statusDanger: "#ef4444",
  statusSuccess: "#22c55e",
  statusWarning: "#f59e0b",
} as unknown as Parameters<typeof MenuProvider>[0]["colors"];

let root: ReactTestRenderer | undefined;

beforeEach(() => {
  windowWidth = 1024;
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
});

describe("computePopoverLayout", () => {
  const origin = { x: 0, y: 0, width: 1000, height: 600 };

  it("places short menus below the trigger without scrolling", () => {
    const layout = computePopoverLayout({
      anchor: { x: 400, y: 120, width: 140, height: 32 },
      origin,
      width: 240,
      align: "end",
      contentHeight: 92,
      maxHeight: 360,
    });
    expect(layout).toEqual({
      left: 300,
      top: 156,
      width: 240,
      maxHeight: 360,
      visibleHeight: 94,
      scrollable: false,
    });
  });

  it("caps tall menus to maxHeight below the trigger and enables scrolling", () => {
    const layout = computePopoverLayout({
      anchor: { x: 400, y: 100, width: 140, height: 32 },
      origin,
      width: 240,
      align: "end",
      contentHeight: 840,
      maxHeight: 360,
    });
    expect(layout.top).toBe(136);
    expect(layout.maxHeight).toBe(360);
    expect(layout.visibleHeight).toBe(360);
    expect(layout.scrollable).toBe(true);
  });

  it("flips above the trigger when space below is tight and scrolls when content still exceeds space above", () => {
    const layout = computePopoverLayout({
      anchor: { x: 400, y: 520, width: 140, height: 32 },
      origin,
      width: 240,
      align: "end",
      contentHeight: 700,
      maxHeight: 360,
    });
    expect(layout.maxHeight).toBe(360);
    expect(layout.visibleHeight).toBe(360);
    expect(layout.top).toBe(520 - 4 - 360);
    expect(layout.scrollable).toBe(true);
  });

  it("clamps to available viewport space when both above and below are shorter than the minimum comfortable side", () => {
    const shortOrigin = { x: 0, y: 0, width: 800, height: 300 };
    const layout = computePopoverLayout({
      anchor: { x: 300, y: 134, width: 120, height: 32 },
      origin: shortOrigin,
      width: 240,
      align: "end",
      contentHeight: 600,
      maxHeight: 360,
    });
    expect(layout.maxHeight).toBe(284);
    expect(layout.visibleHeight).toBe(284);
    expect(layout.top).toBe(8);
    expect(layout.scrollable).toBe(true);
  });

  it("clamps width and horizontal position within a narrow container", () => {
    const narrowOrigin = { x: 0, y: 0, width: 220, height: 500 };
    const layout = computePopoverLayout({
      anchor: { x: 180, y: 80, width: 40, height: 32 },
      origin: narrowOrigin,
      width: 260,
      align: "start",
      contentHeight: 120,
    });
    expect(layout.width).toBe(204);
    expect(layout.left).toBe(8);
  });

  it("handles an unmeasured origin safely", () => {
    const layout = computePopoverLayout({
      anchor: { x: 100, y: 80, width: 120, height: 32 },
      origin: { x: 0, y: 0, width: 0, height: 0 },
      width: 240,
      contentHeight: 600,
      maxHeight: 360,
    });
    expect(layout.maxHeight).toBe(360);
    expect(layout.visibleHeight).toBe(360);
    expect(layout.scrollable).toBe(true);
  });
});

describe("MenuProvider scrollable popover and compact sheet", () => {
  it("renders a ScrollView with bounded height inside the desktop popover when entries overflow", async () => {
    let openMenu!: (spec: MenuSpec) => void;
    function Harness() {
      const menu = useMenu();
      openMenu = menu.open;
      return null;
    }

    const onSelect = vi.fn();
    const entries = Array.from({ length: 25 }, (_, i) => ({
      label: `Provider ${i + 1}`,
      selected: i === 24,
      onSelect: () => onSelect(i + 1),
    }));

    await act(async () => {
      root = create(
        <MenuProvider colors={colors} compact={false}>
          <Harness />
        </MenuProvider>,
      );
    });

    await act(async () => {
      openMenu({
        anchor: { x: 500, y: 120, width: 160, height: 32 },
        align: "end",
        width: 240,
        maxHeight: 360,
        title: "Provider",
        entries,
      });
    });

    const scroll = root!.root.findByType("ScrollView" as never);
    const measuredChild = scroll.props.children;
    await act(async () => {
      measuredChild.props.onLayout({ nativeEvent: { layout: { height: 720 } } });
    });

    const updatedScroll = root!.root.findByType("ScrollView" as never);
    expect(updatedScroll.props.showsVerticalScrollIndicator).toBe(true);
    expect(updatedScroll.props.style.height).toBe(358);

    const lastItem = root!.root.findByProps({ accessibilityLabel: "Provider 25" });
    expect(lastItem.props.accessibilityState.selected).toBe(true);
    await act(async () => {
      lastItem.props.onPress();
    });
    expect(onSelect).toHaveBeenCalledWith(25);
    expect(root!.root.findAllByType("ScrollView" as never)).toHaveLength(0);
  });

  it("renders a scrollable Modal sheet on compact viewports", async () => {
    let openMenu!: (spec: MenuSpec) => void;
    function Harness() {
      const menu = useMenu();
      openMenu = menu.open;
      return null;
    }
    const onSelect = vi.fn();

    await act(async () => {
      root = create(
        <MenuProvider colors={colors} compact>
          <Harness />
        </MenuProvider>,
      );
    });

    await act(async () => {
      openMenu({
        anchor: { x: 100, y: 100, width: 120, height: 44 },
        title: "Provider",
        entries: [
          { label: "Claude", selected: false, onSelect: () => onSelect("claude") },
          { label: "OpenCode", selected: true, onSelect: () => onSelect("opencode") },
        ],
      });
    });

    const modal = root!.root.findByType("ModalHost" as never);
    expect(modal.props.title).toBe("Provider");
    const item = root!.root.findByProps({ accessibilityLabel: "Claude" });
    await act(async () => {
      item.props.onPress();
    });
    expect(onSelect).toHaveBeenCalledWith("claude");
    expect(root!.root.findAllByType("ModalHost" as never)).toHaveLength(0);
  });
});

describe("SelectRow", () => {
  const manyOptions = Array.from({ length: 20 }, (_, i) => ({
    label: `Model ${i + 1}`,
    value: `model-${i + 1}`,
  }));

  it("opens MenuProvider with all options and updates selection on desktop", async () => {
    const onValueChange = vi.fn();
    await act(async () => {
      root = create(
        <MenuProvider colors={colors} compact={false}>
          <SelectRow colors={colors} label="Model" value="model-1" options={manyOptions} onValueChange={onValueChange} />
        </MenuProvider>,
      );
    });

    const trigger = root!.root.findByProps({ accessibilityLabel: "Model: Model 1" });
    await act(async () => {
      trigger.props.onPress();
    });

    const target = root!.root.findByProps({ accessibilityLabel: "Model 20" });
    await act(async () => {
      target.props.onPress();
    });
    expect(onValueChange).toHaveBeenCalledWith("model-20");
  });

  it("opens a Paseo Modal directly when rendered inside a modal or outside MenuProvider", async () => {
    const onValueChange = vi.fn();
    await act(async () => {
      root = create(
        <SelectRow colors={colors} label="Provider" value="model-2" options={manyOptions} onValueChange={onValueChange} />,
      );
    });

    const trigger = root!.root.findByProps({ accessibilityLabel: "Provider: Model 2" });
    await act(async () => {
      trigger.props.onPress();
    });

    const modal = root!.root.findByType("ModalHost" as never);
    expect(modal.props.title).toBe("Provider");
    const target = root!.root.findByProps({ accessibilityLabel: "Model 18" });
    await act(async () => {
      target.props.onPress();
    });
    expect(onValueChange).toHaveBeenCalledWith("model-18");
    expect(root!.root.findAllByType("ModalHost" as never)).toHaveLength(0);
  });

  it("opens a Modal instead of MenuProvider when inModal is set", async () => {
    const onValueChange = vi.fn();
    await act(async () => {
      root = create(
        <MenuProvider colors={colors} compact={false}>
          <SelectRow colors={colors} inModal label="Provider" value="model-1" options={manyOptions} onValueChange={onValueChange} />
        </MenuProvider>,
      );
    });

    const trigger = root!.root.findByProps({ accessibilityLabel: "Provider: Model 1" });
    await act(async () => {
      trigger.props.onPress();
    });

    expect(root!.root.findAllByType("ModalHost" as never)).toHaveLength(1);
    expect(root!.root.findAllByType("ScrollView" as never)).toHaveLength(0);
  });

  it("does not open when disabled or given no options", async () => {
    const onValueChange = vi.fn();
    await act(async () => {
      root = create(
        <SelectRow colors={colors} label="Model" value="Choose a provider first" disabled options={[]} onValueChange={onValueChange} />,
      );
    });

    const trigger = root!.root.findByProps({ accessibilityLabel: "Model: Choose a provider first" });
    expect(trigger.props.disabled).toBe(true);
    await act(async () => {
      trigger.props.onPress();
    });
    expect(root!.root.findAllByType("ModalHost" as never)).toHaveLength(0);
  });
});
