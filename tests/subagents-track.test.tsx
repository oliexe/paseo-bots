import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubagentsTrack } from "../client/chat/SubagentsTrack";
import type { BotHost } from "../client/data";
import type { PaseoAgent } from "../client/paseo";

const mocked = vi.hoisted(() => ({
  invalidateQueries: vi.fn(async () => {}),
  stopAgent: vi.fn(async () => {}),
  toastError: vi.fn(),
}));

vi.mock("@getpaseo/plugin/client/ui", async () => {
  const React = await import("react");
  return {
    Icon: (props: object) => React.createElement("Icon", props),
    ScrollView: (props: object) => React.createElement("ScrollView", props),
    useToast: () => ({ error: mocked.toastError, show: vi.fn() }),
  };
});
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocked.invalidateQueries }),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  ActivityIndicator: "ActivityIndicator",
  Pressable: "Pressable",
  Text: "Text",
  View: "View",
}));
vi.mock("../client/BotSidebar", async () => {
  const React = await import("react");
  return {
    ChatStatusSlot: (props: object) => React.createElement("ChatStatusSlot", props),
  };
});
vi.mock("../client/native", () => ({
  CONTENT_MAX_WIDTH: 820,
  errorText: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  nativeTokens: () => ({ interactionHighlight: "#222", foregroundExtraMuted: "#666", statusDotDanger: "#f12e2f" }),
  useHover: () => ({ hovered: false, hoverProps: {} }),
}));
vi.mock("../client/stop-agent", () => ({ stopAgent: mocked.stopAgent }));
vi.mock("../client/typography", () => ({ ui: (size: number) => size }));
vi.mock("../client/ui/Tooltip", () => ({ tooltip: (label: string) => ({ "data-tooltip": label }) }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = {
  surface0: "#111",
  surface1: "#181818",
  surface2: "#242424",
  foreground: "#eee",
  foregroundMuted: "#999",
  border: "#333",
} as never;

const host: BotHost = {
  api: {} as never,
  key: "local",
  label: "Local",
  isLocal: true,
  online: true,
};

function makeChild(id: string, overrides: Partial<PaseoAgent> = {}): PaseoAgent {
  return {
    id,
    title: id,
    status: "idle",
    updatedAt: "2026-12-16T00:00:00Z",
    createdAt: "2026-12-16T00:00:00Z",
    archivedAt: null,
    internal: false,
    pendingPermissions: [],
    requiresAttention: false,
    attentionReason: null,
    provider: "opencode",
    model: "claude-haiku-4-5",
    ...overrides,
  } as unknown as PaseoAgent;
}

function textContent(node: ReactTestInstance): string {
  return node.findAllByType("Text" as never).map((t) => String(t.props.children)).join(" ");
}

let root: ReactTestRenderer | undefined;
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
});

describe("SubagentsTrack", () => {
  it("renders nothing when there are no subagents", async () => {
    await act(async () => {
      root = create(
        <SubagentsTrack colors={colors} host={host} chatId="chat-1" subagents={[]} compact={false} />,
      );
    });
    expect(root!.toJSON()).toBeNull();
  });

  it("shows collapsed summary pill, expands to list children, opens in Paseo, and stops running children", async () => {
    const onOpenAgentInPaseo = vi.fn();
    const children = [
      makeChild("sub-1", { title: "Latency profiler", status: "running", model: "claude-haiku-4-5" }),
      makeChild("sub-2", { title: "Fetch schema stats", status: "idle", model: "gemini-2.5-flash", waitingOn: 1 } as Partial<PaseoAgent>),
      makeChild("sub-3", { title: "Summary notes", status: "idle", model: "gpt-5.4" }),
    ];

    await act(async () => {
      root = create(
        <SubagentsTrack
          colors={colors}
          host={host}
          chatId="chat-1"
          subagents={children}
          compact={false}
          onOpenAgentInPaseo={onOpenAgentInPaseo}
        />,
      );
    });

    expect(textContent(root!.root)).toContain("3 subagents · 1 working · 1 waiting");

    const expandButton = root!.root.findAllByType("Pressable" as never)[0]!;
    await act(async () => {
      expandButton.props.onPress();
    });

    expect(textContent(root!.root)).toContain("Latency profiler");
    expect(textContent(root!.root)).toContain("Working · claude-haiku-4-5");
    expect(textContent(root!.root)).toContain("Waiting · gemini-2.5-flash");
    expect(textContent(root!.root)).toContain("Done · gpt-5.4");

    const openSecond = root!.root.find((node) => node.props.accessibilityLabel === "Open Fetch schema stats in Paseo");
    await act(async () => {
      openSecond.props.onPress();
    });
    expect(onOpenAgentInPaseo).toHaveBeenCalledWith("sub-2");

    const stopButtons = root!.root.findAll((node) => node.props.accessibilityLabel === "Stop subagent");
    expect(stopButtons).toHaveLength(1);
    await act(async () => {
      await stopButtons[0]!.props.onPress();
    });
    expect(mocked.stopAgent).toHaveBeenCalledWith(host.api, "sub-1");
    expect(onOpenAgentInPaseo).toHaveBeenCalledTimes(1);
    expect(mocked.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["paseo-bots", "subagents", "local", "chat-1"] });
    expect(mocked.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["paseo-bots", "chats"] });
  });

  it("collapses again when chatId changes", async () => {
    const subagents = [makeChild("sub-1", { title: "Worker", status: "running" })];

    await act(async () => {
      root = create(
        <SubagentsTrack colors={colors} host={host} chatId="chat-1" subagents={subagents} compact={false} />,
      );
    });
    await act(async () => {
      root!.root.findAllByType("Pressable" as never)[0]!.props.onPress();
    });
    expect(textContent(root!.root)).toContain("Worker");

    await act(async () => {
      root!.update(
        <SubagentsTrack colors={colors} host={host} chatId="chat-2" subagents={subagents} compact={false} />,
      );
    });
    expect(textContent(root!.root)).not.toContain("Worker");
    expect(textContent(root!.root)).toContain("1 subagent · working");
  });

  it("shows a toast when stopping fails and omits Open affordances when navigation is unavailable", async () => {
    mocked.stopAgent.mockRejectedValueOnce(new Error("Host offline"));
    const subagents = [makeChild("sub-1", { title: "Worker", status: "running" })];

    await act(async () => {
      root = create(
        <SubagentsTrack colors={colors} host={host} chatId="chat-1" subagents={subagents} compact={true} />,
      );
    });
    await act(async () => {
      root!.root.findAllByType("Pressable" as never)[0]!.props.onPress();
    });

    const arrowIcons = root!.root.findAll((node) => node.type === ("Icon" as never) && node.props.name === "ArrowUpRight");
    expect(arrowIcons).toHaveLength(0);

    const stopButton = root!.root.find((node) => node.props.accessibilityLabel === "Stop subagent");
    await act(async () => {
      await stopButton.props.onPress();
    });
    expect(mocked.toastError).toHaveBeenCalledWith("Host offline");
  });
});
