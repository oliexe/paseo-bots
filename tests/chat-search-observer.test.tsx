import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BOT_LIST_UI } from "../shared/bot";
import { BotSidebar } from "../client/BotSidebar";
import { useChatInvalidation } from "../client/data";
import { makeBot } from "./helpers";

const state = vi.hoisted(() => ({ paseo: null as unknown }));

vi.mock("@getpaseo/plugin/client", () => ({
  getPaseoClient: () => null,
  usePaseo: () => state.paseo,
  useHosts: () => [],
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({
  Icon: "Icon",
  ScrollView: "ScrollView",
}));
vi.mock("../client/Avatar", () => ({ Avatar: "Avatar" }));
vi.mock("../client/Splash", () => ({ Splash: "Splash" }));
vi.mock("../client/navigation", () => ({ useOpenLibrary: () => () => {} }));
vi.mock("../client/native", () => ({
  nativeTokens: () => ({
    surfaceSidebar: "#111",
    surfaceSidebarSelected: "#222",
    borderAccent: "#333",
    foregroundExtraMuted: "#666",
    statusDotRunning: "#0af",
    statusDotSuccess: "#0f0",
    statusDotWarning: "#fa0",
    statusDotDanger: "#f00",
  }),
  useHover: () => ({ hovered: false, hoverProps: {} }),
}));
vi.mock("../client/panel/controls", () => ({ SearchField: "SearchField" }));
vi.mock("../client/typography", () => ({ ui: (size: number) => size }));
vi.mock("../client/ui/Menu", () => ({ contextMenuProps: () => ({}), measureAnchor: vi.fn(async () => null) }));
vi.mock("../client/ui/Tooltip", () => ({ tooltip: () => ({}) }));
vi.mock("../client/web", () => ({
  ensureStyle: () => {},
  listenForSidebarBotReorder: () => () => {},
  listenForSidebarChatReorder: () => () => {},
  trackNativeSidebarPosition: () => ({ setLoading: () => {}, track: () => ({ capture: () => {}, dispose: () => {} }), scrollProps: {} }),
  trackSidebarPosition: () => ({ capture: () => {}, dispose: () => {} }),
}));
vi.mock("react-native", async () => {
  const React = await import("react");
  const Pressable = ({ children, style, ...rest }: Record<string, unknown>) =>
    React.createElement("Pressable", { ...rest, style: typeof style === "function" ? style({ pressed: false }) : style }, children as React.ReactNode);
  return {
    Animated: {
      Value: class { interpolate() { return 0; } setValue() {} },
      View: "AnimatedView",
      loop: () => ({ start: () => {}, stop: () => {} }),
      sequence: () => ({}),
      timing: () => ({}),
    },
    Easing: { linear: (v: number) => v },
    Platform: { OS: "web" },
    Pressable,
    Text: "Text",
    View: "View",
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReactTestRenderer | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  vi.useRealTimers();
});

function Invalidator() {
  useChatInvalidation(true);
  return null;
}

describe("BotSidebar search observer meta", () => {
  it("keeps bot workspace meta so unlabeled chats still refresh while searching", async () => {
    vi.useFakeTimers();
    const bot = makeBot({ id: "bot-a", name: "Alpha", cwd: null, chatWorkspace: "background" });
    let listener: ((update: unknown) => void) | null = null;
    let chatFetches = 0;
    const workspace = {
      id: "wks-a",
      background: true,
      projectRootPath: "/data/Bots",
      workspaceDirectory: "/data/Bots/bot-a",
      title: "Alpha",
    };
    state.paseo = {
      agents: {
        subscribe: (next: (update: unknown) => void) => {
          listener = next;
          return () => { listener = null; };
        },
        ref: () => ({ address: { serverId: "srv-1" } }),
        list: vi.fn(async (options: { subscribe?: unknown; filter?: { workspaceId?: string } }) => {
          if (options.subscribe) return { entries: [], subscription: { release: async () => {} } };
          if (options.filter?.workspaceId === "wks-a") {
            chatFetches += 1;
            return {
              entries: [{
                agent: {
                  id: `chat-${chatFetches}`,
                  title: "Alpha chat",
                  status: "idle",
                  updatedAt: "2026-12-01T00:00:00Z",
                  createdAt: "2026-12-01T00:00:00Z",
                  archivedAt: null,
                  labels: {},
                  internal: false,
                  pendingPermissions: [],
                },
              }],
              pageInfo: { hasMore: false, nextCursor: null },
            };
          }
          return { entries: [], pageInfo: { hasMore: false, nextCursor: null } };
        }),
      },
      workspaces: {
        list: vi.fn(async () => ({ entries: [workspace], pageInfo: { hasMore: false, nextCursor: null } })),
      },
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
        <QueryClientProvider client={queryClient}>
          <Invalidator />
          <BotSidebar
            colors={colors}
            bots={[bot]}
            openTab={null}
            hiddenArchivedCount={0}
            selection={null}
            ui={DEFAULT_BOT_LIST_UI}
            localHost={{ id: "srv-1", label: "Local" }}
            touch={false}
            bottomInset={0}
            onToggle={() => {}}
            onTogglePinnedSection={() => {}}
            onShowArchived={() => {}}
            onSelect={() => {}}
            onNewBot={() => {}}
            onBotMenu={() => {}}
            onChatMenu={() => {}}
            onReorderChats={() => {}}
            onDisplayMenu={() => {}}
            onEditTeam={() => {}}
            onTeamMap={() => {}}
          />
        </QueryClientProvider>,
      );
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(chatFetches).toBe(1);

    await act(async () => {
      root!.root.findByType("SearchField" as never).props.onChangeText("alpha");
      await vi.advanceTimersByTimeAsync(10);
    });
    const chatsQuery = queryClient.getQueryCache().find({ queryKey: ["paseo-bots", "chats", "srv-1", "bot-a"] });
    expect(chatsQuery?.getObserversCount()).toBe(2);
    expect(chatsQuery?.meta).toEqual({ bot: { id: "bot-a", name: "Alpha", cwd: null, chatWorkspace: "background" } });

    await act(async () => {
      listener?.({
        kind: "upsert",
        agent: {
          id: "unlabeled-new",
          workspaceId: "wks-a",
          updatedAt: "2026-12-02T00:00:00Z",
          status: "running",
          labels: {},
          internal: false,
        },
      });
      await vi.advanceTimersByTimeAsync(1_600);
    });
    expect(chatFetches).toBe(2);
    queryClient.clear();
  });
});
