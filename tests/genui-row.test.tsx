import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RowContent, type RowContext } from "../client/chat/stream/rows";
import type { StreamRow } from "../client/chat/stream/model";

type GenuiRow = Extract<StreamRow, { kind: "genui" }>;

// Stand-ins for the genui renderer: they record the props they receive so the
// test never needs the real compiler, RPC or web iframe.
const standins = vi.hoisted(() => ({
  spec: [] as Record<string, unknown>[],
  app: [] as Record<string, unknown>[],
}));
const openWorkspaceFile = vi.hoisted(() => vi.fn((_path: string) => true));
vi.mock("paseo-plugin-genui/client/live-ui", () => ({
  SpecBlockView: (props: Record<string, unknown>) => { standins.spec.push(props); return "SpecBlockView"; },
  AppBlockView: (props: Record<string, unknown>) => { standins.app.push(props); return "AppBlockView"; },
}));
vi.mock("paseo-plugin-genui/client/web", () => ({ openWorkspaceFile: (path: string) => openWorkspaceFile(path) }));
// The bots server has no genui.load_data: every RPC the genui loaders issue rejects,
// exactly what happens when the renderer runs inside this plugin's contribution.
const rpc = vi.hoisted(() => ({ invoke: vi.fn(async () => { throw new Error("unknown method: genui.load_data"); }) }));
vi.mock("@getpaseo/plugin/client", () => ({
  usePaseo: () => { throw new Error("usePaseo must run inside a contributed plugin surface"); },
  useAgent: () => ({}),
  useRpc: () => rpc.invoke,
  useComposers: () => [],
  useSettings: () => ({ status: "ready", values: {} }),
  openExternalUrl: vi.fn(),
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({
  Icon: "Icon", Modal: "Modal", Markdown: "Markdown", ScrollView: "ScrollView",
  copyText: vi.fn(), useToast: () => ({ error: vi.fn(), show: vi.fn() }),
  SettingsAction: "SettingsAction", SettingsCard: "SettingsCard", SettingsInput: "SettingsInput",
  SettingsRow: "SettingsRow", SettingsSection: "SettingsSection", SettingsSelect: "SettingsSelect",
  SettingsSwitch: "SettingsSwitch",
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web", select: (options: Record<string, unknown>) => options.web ?? options.default },
  View: "View", Text: "Text", Pressable: "Pressable", Image: "Image",
  ActivityIndicator: "ActivityIndicator",
  Animated: {
    Value: class { setValue() {} interpolate() { return this; } addListener() { return ""; } removeListener() {} },
    View: "AnimatedView", Text: "AnimatedText",
    timing: () => ({ start: (done: (state: { finished: boolean }) => void) => done({ finished: true }), stop: () => {} }),
    loop: (component: unknown) => component, sequence: (components: unknown[]) => components[0],
  },
  Easing: { inOut: () => (t: number) => t, out: () => (t: number) => t, in: () => (t: number) => t, quad: () => (t: number) => t },
  Alert: { alert: vi.fn() },
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
  NativeModules: {},
  TurboModuleRegistry: { get: () => null },
  useWindowDimensions: () => ({ width: 800, height: 600 }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReactTestRenderer | undefined;
beforeEach(() => { standins.spec.length = 0; standins.app.length = 0; openWorkspaceFile.mockClear(); rpc.invoke.mockClear(); });
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; });

const theme = { colors: { foreground: "#fff", foregroundMuted: "#999", surface0: "#000", surface1: "#111", surface2: "#222", surface3: "#333", border: "#444", statusDanger: "#f00" } } as unknown as RowContext["theme"];
const sendToAgent = vi.fn(async () => {});
const playAudio = vi.fn(async () => {});

function makeContext(overrides: Partial<RowContext> = {}): RowContext {
  return {
    colors: {} as RowContext["colors"],
    theme,
    compact: false,
    platform: "web",
    agentId: "chat",
    botId: "bot",
    attachmentsFor: () => [],
    sendToAgent,
    playAudio,
    ...overrides,
  };
}

const genuiRow = (overrides: Partial<GenuiRow> = {}): GenuiRow => ({
  kind: "genui", key: "e102:genui:0", timestamp: 1_700_000_000_000, language: "ui",
  code: 'Card("x", [Metric("n", 1)])', complete: true, fenceIndex: 0, ...overrides,
});

async function mount(row: GenuiRow, overrides: Partial<RowContext> = {}) {
  await act(async () => { root = create(<RowContent row={row} context={makeContext(overrides)} compactBottom={false} />); });
  return root!.root;
}

describe("genui stream rows", () => {
  it("renders a ui fence with SpecBlockView", async () => {
    const row = genuiRow();
    await mount(row);
    expect(standins.spec).toHaveLength(1);
    expect(standins.app).toHaveLength(0);
    const props = standins.spec[0]!;
    expect(props.code).toBe('Card("x", [Metric("n", 1)])');
    expect(props.complete).toBe(true);
    expect(props.stateKey).toBe(`paseo.genui:chat:${row.timestamp}:0`);
    expect(props.scope).toEqual({ agentId: "chat" });
    expect(props.send).toBe(sendToAgent);
    expect(props.playAudio).toBe(playAudio);
    expect(props.theme).toBe(theme);
    expect(props.compact).toBe(false);
    expect(props.platform).toBe("web");
    expect(typeof props.openFile).toBe("function");
  });

  it("renders an app fence with AppBlockView", async () => {
    const code = "<html><body>hello</body></html>";
    await mount(genuiRow({ language: "app", code }));
    expect(standins.app).toHaveLength(1);
    expect(standins.spec).toHaveLength(0);
    expect(standins.app[0]!.html).toBe(code);
    expect(standins.app[0]!.complete).toBe(true);
    expect(standins.app[0]!.theme).toBe(theme);
  });

  it("shows a placeholder without an agent and renders no block", async () => {
    const tree = await mount(genuiRow(), { agentId: null });
    expect(standins.spec).toHaveLength(0);
    expect(standins.app).toHaveLength(0);
    const texts = tree.findAllByType("Text" as never);
    expect(texts.some((text) => text.props.children === "Open this chat to view the card")).toBe(true);
  });

  it("uses the message id for the state key when present, else the timestamp", async () => {
    await mount(genuiRow({ messageId: "msg-42" }));
    expect(standins.spec[standins.spec.length - 1]!.stateKey).toBe("paseo.genui:chat:msg-42:0");
    await act(async () => { root!.unmount(); });
    root = undefined;
    await mount(genuiRow());
    expect(standins.spec[standins.spec.length - 1]!.stateKey).toBe("paseo.genui:chat:1700000000000:0");
  });

  it("passes openFile only on web", async () => {
    await mount(genuiRow(), { platform: "ios" });
    expect(standins.spec[0]!.openFile).toBeNull();
  });
});

describe("data-loading genui cards", () => {
  // The real useLoadedData hook with the real compiler: when the load RPC is
  // unavailable (this plugin's server has no genui.load_data) the loader must
  // store an error entry, not crash the stream.
  it("stores a load error instead of crashing when the load RPC is unavailable", async () => {
    const { compileStreaming } = await import("paseo-plugin-genui/shared/core/streaming");
    const { useLoadedData } = await import("paseo-plugin-genui/client/loaders");
    let data: ReadonlyMap<string, { ok: boolean }> | null = null;
    function Harness() {
      const program = compileStreaming('Card("x", [Json(Load("data.json"))])').program;
      data = useLoadedData({ agentId: "chat" }, program);
      return null;
    }
    await act(async () => { root = create(<Harness />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(rpc.invoke).toHaveBeenCalled();
    expect(data).not.toBeNull();
    const values = [...data!.values()];
    expect(values).toHaveLength(1);
    expect(values[0]!.ok).toBe(false);
  });
});
