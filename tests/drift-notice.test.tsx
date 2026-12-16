import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { DriftNotice } from "../client/chat/DriftNotice";

vi.mock("@getpaseo/plugin/client/ui", () => ({ Icon: "Icon" }));
vi.mock("react-native", async () => {
  const React = await import("react");
  const Pressable = ({ children, style, ...rest }: Record<string, unknown>) =>
    React.createElement("Pressable", { ...rest, style: typeof style === "function" ? style({ pressed: false }) : style }, children as React.ReactNode);
  return { Platform: { OS: "web", select: (map: Record<string, unknown>) => map.web ?? map.default }, Pressable, Text: "Text", View: "View" };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = { surface0: "#111", surface1: "#1a1a1a", surface2: "#262626", foreground: "#fff", foregroundMuted: "#999", border: "#333" } as never;

function render(drift: Parameters<typeof DriftNotice>[0]["drift"], onNewChat = vi.fn()) {
  let root!: ReactTestRenderer;
  act(() => { root = create(<DriftNotice colors={colors} drift={drift} onNewChat={onNewChat} />); });
  const text = () => root.root.findAllByType("Text" as never).map((node) => [node.props.children].flat().join("")).join(" | ");
  return { root, text, onNewChat };
}

describe("DriftNotice", () => {
  it("names both models when the provider changed", () => {
    const { text } = render({ provider: true, setup: false, from: "Claude · Opus", to: "Codex · GPT" });
    expect(text()).toContain("This chat runs on Claude · Opus. New chats use Codex · GPT.");
  });

  it("explains a setup change and covers both at once", () => {
    expect(render({ provider: false, setup: true, from: "a", to: "b" }).text()).toContain("soul, skills or tools changed");
    expect(render({ provider: true, setup: true, from: "Claude", to: "Codex" }).text()).toContain("This chat runs on Claude with earlier settings. New chats use Codex");
  });

  it("starts a new chat and can be dismissed", () => {
    const { root, onNewChat } = render({ provider: false, setup: true, from: "a", to: "b" });
    const buttons = root.root.findAllByType("Pressable" as never);
    act(() => buttons.find((node) => node.props.accessibilityLabel === undefined)!.props.onPress());
    expect(onNewChat).toHaveBeenCalledTimes(1);
    act(() => buttons.find((node) => node.props.accessibilityLabel === "Dismiss")!.props.onPress());
    expect(root.toJSON()).toBeNull();
  });
});
