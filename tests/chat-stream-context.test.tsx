import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatStream } from "../client/chat/Stream";
import type { ChatState } from "../client/useChat";

const rowRenders = vi.hoisted(() => [] as Array<{ key: string; context: { openChat?: (chatId: string) => void } }>);

vi.mock("react-native", async () => {
  const React = await import("react");
  const Platform = { OS: "web", select: (map: Record<string, unknown>) => map.web ?? map.default };
  class Value {
    value: number;
    constructor(value: number) {
      this.value = value;
    }
    setValue(value: number) {
      this.value = value;
    }
    interpolate() {
      return "";
    }
  }
  const Animated = {
    Value,
    timing: () => ({ start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }), stop: () => {} }),
    View: "AnimatedView",
    loop: () => ({ start() {}, stop() {} }),
    sequence: () => ({}),
  };
  return {
    ActivityIndicator: "ActivityIndicator",
    Alert: { alert: vi.fn() },
    Animated,
    Easing: { linear: {}, inOut: (value: unknown) => value, quad: {} },
    Platform,
    Pressable: "Pressable",
    Text: "Text",
    View: "View",
    // Keep the unused React import referenced so the async factory stays valid.
    __React: React,
  };
});
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const React = await import("react");
  const FlatList = React.forwardRef((props: { data: Array<{ row: { key: string } }>; renderItem: (info: { item: unknown; index: number }) => import("react").ReactNode }, _ref: unknown) =>
    React.createElement(
      React.Fragment,
      null,
      props.data.map((item, index) => React.createElement(React.Fragment, { key: item.row.key }, props.renderItem({ item, index }))),
    ),
  );
  return { FlatList, Icon: "Icon", useToast: () => ({ show: vi.fn(), error: vi.fn() }) };
});
vi.mock("../client/chat/stream/rows", async () => {
  const React = await import("react");
  return {
    RowFrame: ({ children }: { children: import("react").ReactNode }) => React.createElement(React.Fragment, null, children),
    RowContent: (props: { row: { key: string }; context: { openChat?: (chatId: string) => void } }) => {
      rowRenders.push({ key: props.row.key, context: props.context });
      return null;
    },
    CompletedTurnFooter: () => null,
    WaitingIndicator: () => null,
    WorkingIndicator: () => null,
  };
});
vi.mock("../client/chat/Permission", () => ({ PermissionCard: () => null }));
vi.mock("../client/chat/FindBar", () => ({ FindBar: () => null }));
vi.mock("../client/chat/stream/ui", () => ({ SecondaryButton: () => null }));
vi.mock("../client/chat/composer/storage", () => ({ useSendBehavior: () => "steer", useSendShortcut: () => "enter" }));
vi.mock("../client/chat/composer/card-send", () => ({ sendCardText: vi.fn(async () => {}) }));
vi.mock("../client/typography", () => ({ ui: (size: number) => size }));
vi.mock("../client/ui/Tooltip", () => ({ tooltip: () => ({}) }));
vi.mock("../client/speech", () => ({ canSpeak: false, speak: vi.fn(), stopSpeaking: vi.fn() }));
vi.mock("../client/i18n", () => ({ useStrings: () => (key: string) => key, tr: (_strings: unknown, key: string) => key }));
vi.mock("../client/i18n/chat", () => ({ chatStrings: { message: (key: string) => key, resources: { en: {} } } }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = {
  surface0: "#000",
  surface1: "#111",
  surface2: "#222",
  foreground: "#fff",
  foregroundMuted: "#aaa",
  border: "#333",
  statusDanger: "#f00",
} as never;
const theme = { colors } as never;

const entries = [
  { provider: "claude", seqStart: 1, seqEnd: 1, timestamp: "2026-11-15T12:00:00Z", item: { type: "user_message", text: "hello" } },
  { provider: "claude", seqStart: 2, seqEnd: 2, timestamp: "2026-11-15T12:00:01Z", item: { type: "assistant_message", text: "hi" } },
];
const chat: ChatState = {
  entries: entries as never,
  agent: null,
  loading: false,
  error: null,
  hasOlder: false,
  loadingOlder: false,
  retrying: false,
  loadOlder: vi.fn(),
  retry: vi.fn(),
};

let root: ReactTestRenderer | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  rowRenders.length = 0;
});

describe("ChatStream stable row context", () => {
  it("does not re-render historical rows when only inline callback props change, while forwarding the latest callbacks", async () => {
    const openCalls: Array<[number, string]> = [];
    function Harness({ tick, omitOpenChat = false }: { tick: number; omitOpenChat?: boolean }) {
      return (
        <ChatStream
          colors={colors}
          theme={theme}
          chat={chat}
          api={null}
          agentId="chat"
          compact={false}
          platform="web"
          keyboardOpen={false}
          typeVersion={0}
          {...(omitOpenChat ? {} : { onOpenChat: (chatId: string) => openCalls.push([tick, chatId]) })}
          onOpenBotChat={(botId, chatId) => openCalls.push([tick, `${botId}:${chatId}`])}
          onOpenInPaseo={() => openCalls.push([tick, "paseo"])}
          onUseDraft={(text) => openCalls.push([tick, `draft:${text}`])}
          onQuote={() => openCalls.push([tick, "quote"])}
          onFork={() => openCalls.push([tick, "fork"])}
          onBookmark={() => openCalls.push([tick, "bookmark"])}
          playAudio={async () => {}}
        />
      );
    }

    await act(async () => {
      root = create(<Harness tick={0} />);
    });
    const initialRenders = rowRenders.length;
    expect(initialRenders).toBe(2);
    const initialContext = rowRenders[0]!.context;
    expect(typeof initialContext.openChat).toBe("function");

    await act(async () => {
      root!.update(<Harness tick={1} />);
    });
    expect(rowRenders.length).toBe(initialRenders);
    initialContext.openChat!("chat-1");
    expect(openCalls.at(-1)).toEqual([1, "chat-1"]);

    await act(async () => {
      root!.update(<Harness tick={2} omitOpenChat />);
    });
    expect(rowRenders.length).toBeGreaterThan(initialRenders);
    expect(rowRenders.at(-1)!.context.openChat).toBeUndefined();
  });
});
