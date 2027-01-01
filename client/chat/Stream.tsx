import type { PluginTheme } from "@getpaseo/plugin";
import type { PaseoApi } from "../paseo";
import { FlatList, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  type FlatList as NativeFlatList,
  type HostInstance,
  type LayoutChangeEvent,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import type { ComposerAttachment } from "../../shared/attachments";
import type { BotVoice } from "../../shared/bot";
import { bookmarkMatchesRow, type MessageBookmark } from "../../shared/bookmarks";
import { agentWaitingOn } from "../../shared/sidebar";
import { CONTENT_MAX_WIDTH, nativeTokens } from "../native";
import { sentAttachments } from "../sent-attachments";
import { canSpeak, speak, stopSpeaking } from "../speech";
import { ui } from "../typography";
import type { ChatState } from "../useChat";
import { ROUTINE_LABEL } from "../../shared/chat";
import { routineEntries } from "./stream/routines";
import { PermissionCard } from "./Permission";
import { FindBar } from "./FindBar";
import { applyAgentStepsLevel, buildRows, chatKeyboardDismissMode, DEFAULT_AGENT_STEPS_LEVEL, findRows, layoutStream, retainLayout, type AgentStepsLevel, type StreamEntry, type StreamLayout, type StreamLayoutItem, type StreamRow } from "./stream/model";
import { CompletedTurnFooter, RowContent, RowFrame, WaitingIndicator, WorkingIndicator, type RowContext } from "./stream/rows";
import { SecondaryButton } from "./stream/ui";
import { useSendBehavior } from "./composer/storage";
import { sendCardText } from "./composer/card-send";
import { tooltip } from "../ui/Tooltip";
import { scrollWebListToEnd, settleWebListAtEnd, watchWebListSize } from "../web";
import { useStrings } from "../i18n";
import { chatStrings } from "../i18n/chat";

type Colors = PluginTheme["colors"];

// Follow new output only near the bottom and load older history near the top.
const WEB_NEAR_BOTTOM = 64;
const NATIVE_NEAR_BOTTOM = 32;
const HISTORY_START_THRESHOLD = 96;
const EMPTY_ATTACHMENTS: ComposerAttachment[] = [];
const EMPTY_PERMISSIONS: NonNullable<ChatState["agent"]>["pendingPermissions"] = [];
const BASE_INITIAL_NUM_TO_RENDER = 12;
/** Let native list measurements and virtualization batches settle before revealing an opening chat. */
const NATIVE_INITIAL_SETTLE_STEP_MS = 50;
const NATIVE_INITIAL_SETTLE_MAX_MS = 300;
const NATIVE_INITIAL_SETTLE_PASSES = 2;
/** Cap forward initial rendering so long paginated histories still virtualize. */
export const WEB_INITIAL_RENDER_CAP = 200;

/**
 * On forward lists (`inverted={false}`), the newest messages sit at
 * the end of `data`. Rendering only the top 12 rows leaves the bottom as an
 * unmeasured blank spacer when scrolling to the end (and when
 * `VirtualizedList` skips window expansion while a retained screen is hidden).
 */
export function webInitialNumToRender(count: number): number {
  return Math.min(WEB_INITIAL_RENDER_CAP, Math.max(BASE_INITIAL_NUM_TO_RENDER, count));
}

export interface ChatStreamProps {
  colors: Colors;
  /** The full theme, for renderers that need more than colors (genui cards). */
  theme: PluginTheme;
  chat: ChatState;
  api: PaseoApi | null;
  agentId: string | null;
  compact: boolean;
  platform: "ios" | "android" | "web";
  keyboardOpen: boolean;
  /** Plays a genui card's audio; null when the client hasn't captured one. */
  playAudio?: ((dataUrl: string) => Promise<void>) | null;
  /** Bumps when Paseo's font sizes change, so rows re-render. */
  typeVersion: number;
  onOpenChat?(chatId: string): void;
  onOpenBotChat?(botId: string, chatId: string): void;
  /** Opens this chat in Paseo's own chat view; unset when the app can't navigate there. */
  onOpenInPaseo?(): void;
  /** Set for bots on this host, whose approval cards can save commands. */
  botId?: string;
  /** How the bot's turns are read aloud. */
  voice?: BotVoice;
  /** Whether the find bar is open. */
  findOpen?: boolean;
  onCloseFind?(): void;
  onUseDraft?(text: string): void;
  onFork?(row: import("./stream/fork").ForkRow): void;
  onQuote?(row: Extract<StreamRow, { kind: "user" | "assistant" }>): void;
  onBookmark?(row: Extract<StreamRow, { kind: "user" | "assistant" }>, saved: boolean): void;
  bookmarkedRows?: ReadonlySet<string>;
  revealBookmark?: MessageBookmark | null;
  onRevealComplete?(): void;
  /** How much of each turn's thoughts and tool calls to display. Defaults to `"standard"`. */
  stepsLevel?: AgentStepsLevel;
}

/** Whether a turn is running, as the stream shows it. */
function isTurnRunning(chat: ChatState): boolean {
  return chat.agent?.status === "running" || chat.agent?.status === "initializing";
}

export function ChatStream({ colors, theme, chat, api, agentId, compact, platform, keyboardOpen, typeVersion, playAudio, onOpenChat, onOpenBotChat, onOpenInPaseo, botId, voice, findOpen = false, onCloseFind, onUseDraft, onQuote, onFork, onBookmark, bookmarkedRows, revealBookmark, onRevealComplete, stepsLevel = DEFAULT_AGENT_STEPS_LEVEL }: ChatStreamProps) {
  const t = useStrings(chatStrings);
  const toast = useToast();
  const sendBehavior = useSendBehavior();
  const callbacksRef = useRef({
    onOpenChat,
    onOpenBotChat,
    onOpenInPaseo,
    onUseDraft,
    onQuote,
    onFork,
    onBookmark,
    playAudio,
    sendToAgent: (text: string) => sendCardText(api, agentId, text, sendBehavior),
  });
  callbacksRef.current = {
    onOpenChat,
    onOpenBotChat,
    onOpenInPaseo,
    onUseDraft,
    onQuote,
    onFork,
    onBookmark,
    playAudio,
    sendToAgent: (text: string) => sendCardText(api, agentId, text, sendBehavior),
  };
  const hasOpenChat = Boolean(onOpenChat);
  const hasOpenBotChat = Boolean(onOpenBotChat);
  const hasOpenInPaseo = Boolean(onOpenInPaseo);
  const hasUseDraft = Boolean(onUseDraft);
  const hasQuote = Boolean(onQuote);
  const hasFork = Boolean(onFork);
  const hasBookmark = Boolean(onBookmark);
  const hasPlayAudio = Boolean(playAudio);
  const stableOpenChat = useMemo<((chatId: string) => void) | undefined>(
    () => (hasOpenChat ? (chatId: string) => callbacksRef.current.onOpenChat?.(chatId) : undefined),
    [hasOpenChat],
  );
  const stableOpenBotChat = useMemo<((botId: string, chatId: string) => void) | undefined>(
    () => (hasOpenBotChat ? (botId: string, chatId: string) => callbacksRef.current.onOpenBotChat?.(botId, chatId) : undefined),
    [hasOpenBotChat],
  );
  const stableOpenInPaseo = useMemo<(() => void) | undefined>(
    () => (hasOpenInPaseo ? () => callbacksRef.current.onOpenInPaseo?.() : undefined),
    [hasOpenInPaseo],
  );
  const stableUseDraft = useMemo<((text: string) => void) | undefined>(
    () => (hasUseDraft ? (text: string) => callbacksRef.current.onUseDraft?.(text) : undefined),
    [hasUseDraft],
  );
  const stableQuote = useMemo<((row: Extract<StreamRow, { kind: "user" | "assistant" }>) => void) | undefined>(
    () => (hasQuote ? (row: Extract<StreamRow, { kind: "user" | "assistant" }>) => callbacksRef.current.onQuote?.(row) : undefined),
    [hasQuote],
  );
  const stableFork = useMemo<((row: import("./stream/fork").ForkRow) => void) | undefined>(
    () => (hasFork ? (row: import("./stream/fork").ForkRow) => callbacksRef.current.onFork?.(row) : undefined),
    [hasFork],
  );
  const stableBookmark = useMemo<((row: Extract<StreamRow, { kind: "user" | "assistant" }>, saved: boolean) => void) | undefined>(
    () => (hasBookmark ? (row: Extract<StreamRow, { kind: "user" | "assistant" }>, saved: boolean) => callbacksRef.current.onBookmark?.(row, saved) : undefined),
    [hasBookmark],
  );
  const stablePlayAudio = useMemo<((dataUrl: string) => Promise<void>) | undefined>(
    () => (hasPlayAudio ? (dataUrl: string) => callbacksRef.current.playAudio?.(dataUrl) ?? Promise.resolve() : undefined),
    [hasPlayAudio],
  );
  const stableSendToAgent = useMemo(() => (text: string) => callbacksRef.current.sendToAgent(text), []);
  const [detailsFor, setDetailsFor] = useState<string | null>(null);
  const expanded = detailsFor === agentId;
  const busy = isTurnRunning(chat);
  const routine = chat.agent?.labels?.[ROUTINE_LABEL];
  const activeTurnId = chat.agent?.activeTurn?.turnId;
  const projection = useMemo(() => routine
    ? routineEntries(chat.entries as unknown as StreamEntry[], busy, activeTurnId)
    : null, [routine, chat.entries, busy, activeTurnId]);
  const raw = expanded || !!revealBookmark || !!chat.agent?.pendingPermissions?.length || chat.agent?.status === "error";
  const visible = !raw && projection ? projection.entries : (chat.entries as unknown as StreamEntry[]);
  const running = busy && (raw || !projection?.working);
  const waitingOn = agentWaitingOn(chat.agent);
  // Android scrolls the native text caret into view without accounting for
  // inversion, so an inverted list moves the field away with each edit.
  const inverted = platform === "ios";
  const list = useRef<NativeFlatList<StreamLayoutItem>>(null);
  const scrollRetry = useRef<{ timer: ReturnType<typeof setTimeout> | null; attempts: number }>({ timer: null, attempts: 0 });
  useEffect(() => () => { if (scrollRetry.current.timer) clearTimeout(scrollRetry.current.timer); }, []);
  const previousLayout = useRef<StreamLayout | null>(null);
  const layout = useMemo(() => {
    const next = retainLayout(previousLayout.current, layoutStream(applyAgentStepsLevel(buildRows(visible, running), stepsLevel), running));
    previousLayout.current = next;
    return next;
  }, [visible, running, stepsLevel]);
  const data = useMemo(() => (inverted ? [...layout.items].reverse() : layout.items), [layout.items, inverted]);
  const permissions = chat.agent?.pendingPermissions ?? EMPTY_PERMISSIONS;
  const cwd = chat.agent?.cwd;

  // ---------------------------------------------------------------- scrolling

  const [nearBottom, setNearBottom] = useState(true);
  const nearBottomRef = useRef(true);
  // Both native lists start at the bottom: Android's forward list first measures
  // a partial render window, and iOS's inverted list can be moved by native
  // content-position keeping during its first layout. Keep pinning to the end
  // through those changes until the reader deliberately scrolls.
  const initialFollow = useRef(true);
  // Hide the opening position until the list has settled at the bottom.
  const [revealed, setRevealed] = useState(() => !!revealBookmark);
  const hadLoadingSpinner = useRef(chat.loading);
  if (chat.loading) hadLoadingSpinner.current = true;
  const hasData = data.length > 0;
  const metrics = useRef({ offset: 0, content: 0, viewport: 0 });
  // A native scroll event can report the new viewport before onLayout.
  const lastLayoutHeight = useRef(0);
  const focusedInput = useRef<HostInstance | null>(null);
  /** Set while a forward list loads an older page above the reader. */
  const olderAnchor = useRef(false);
  const lastKey = useRef<string | null>(null);
  const lastUserMessageId = useRef<string | null>(null);

  const stopInitialFollow = () => {
    initialFollow.current = false;
    setRevealed(true);
  };

  const updateNearBottom = (value: boolean) => {
    nearBottomRef.current = value;
    setNearBottom((current) => (current === value ? current : value));
  };

  const scrollForwardToEnd = useCallback((animated: boolean) => {
    if (platform === "web") scrollWebListToEnd(list.current, animated);
    else if (platform === "android") list.current?.scrollToEnd({ animated });
  }, [platform]);

  const pinEnd = useCallback(
    (animated: boolean) => {
      if (inverted) list.current?.scrollToOffset({ offset: 0, animated });
      else scrollForwardToEnd(animated);
    },
    [inverted, scrollForwardToEnd],
  );

  const scrollToBottom = useCallback(
    (animated: boolean) => {
      initialFollow.current = true;
      updateNearBottom(true);
      pinEnd(animated);
    },
    [pinEnd],
  );

  const maybeLoadOlder = () => {
    const { offset, content, viewport } = metrics.current;
    const fromStart = inverted ? content - viewport - offset : offset;
    if (fromStart > HISTORY_START_THRESHOLD || !chat.hasOlder || chat.loadingOlder || content <= 0) return;
    if (!inverted) olderAnchor.current = true;
    chat.loadOlder();
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    metrics.current = { offset: contentOffset.y, content: contentSize.height, viewport: layoutMeasurement.height };
    // Keep the reader's pre-keyboard distance until onLayout handles the resize.
    if (platform === "android" && keyboardOpen && layoutMeasurement.height < lastLayoutHeight.current) return;
    const distance = inverted ? contentOffset.y : contentSize.height - (contentOffset.y + layoutMeasurement.height);
    const nearEnd = distance <= (platform === "web" ? WEB_NEAR_BOTTOM : NATIVE_NEAR_BOTTOM);
    if (!initialFollow.current || nearEnd) updateNearBottom(nearEnd);
    if (!initialFollow.current) maybeLoadOlder();
  };

  const onContentSizeChange = (_width: number, height: number) => {
    const previous = metrics.current.content;
    metrics.current.content = height;
    // A short page that doesn't fill the viewport never scrolls, so check the history start here too.
    if (inverted || height <= metrics.current.viewport + HISTORY_START_THRESHOLD) maybeLoadOlder();
    if (inverted) {
      // Pinning an inverted iOS list means returning to its zero offset.
      if (initialFollow.current && height !== previous) pinEnd(false);
      return;
    }
    if (initialFollow.current) {
      // Opening measurements and later virtualization batches can each move
      // the estimated end; keep chasing it until the reader drags.
      if (height > 0 && height !== previous) pinEnd(false);
      return;
    }
    if (olderAnchor.current && !nearBottomRef.current) {
      // Older history (and its spinner) went in above: keep the reader where they were.
      const delta = height - previous;
      if (delta !== 0 && previous > 0) {
        const offset = Math.max(0, metrics.current.offset + delta);
        list.current?.scrollToOffset({ offset, animated: false });
        metrics.current.offset = offset;
      }
      return;
    }
    if (nearBottomRef.current && !focusedInput.current && height !== previous) pinEnd(false);
  };

  // Only focus events from inside the list bubble here, never the composer.
  const revealInput = (input: HostInstance) => {
    const viewport = list.current?.getNativeScrollRef();
    if (!viewport || !("measureInWindow" in viewport)) return;
    viewport.measureInWindow((_x, top, _width, height) => {
      input.measureInWindow((_inputX, y, _inputWidth, inputHeight) => {
        if (focusedInput.current !== input) return;
        // Increasing the forward offset moves the field up on screen.
        const delta = y < top ? y - top : Math.max(0, y + inputHeight - (top + height));
        if (delta) list.current?.scrollToOffset({ offset: Math.max(0, metrics.current.offset + delta), animated: false });
      });
    });
  };

  const onInputFocus = () => {
    focusedInput.current = TextInput.State.currentlyFocusedInput();
    if (!focusedInput.current) return;
    stopInitialFollow();
    if (keyboardOpen) revealInput(focusedInput.current);
  };

  const onLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    const shrank = height < lastLayoutHeight.current;
    lastLayoutHeight.current = height;
    metrics.current.viewport = height;
    if (focusedInput.current) {
      if (keyboardOpen && shrank) revealInput(focusedInput.current);
    } else if (initialFollow.current || nearBottomRef.current) {
      // Composer, keyboard and header resizes while attached to the end must
      // keep the latest message visible on both list orientations.
      pinEnd(false);
    }
  };

  useLayoutEffect(() => {
    if (platform !== "web" || chat.loading) return;
    return watchWebListSize(list.current, () => {
      if (initialFollow.current || nearBottomRef.current) scrollWebListToEnd(list.current);
    });
  }, [platform, chat.loading]);

  useLayoutEffect(() => {
    if (revealed || chat.loading) return;
    const finish = () => setRevealed(true);
    if (!initialFollow.current || !hasData) {
      finish();
      return;
    }
    if (platform === "web") {
      if (typeof settleWebListAtEnd !== "function") {
        scrollWebListToEnd(list.current);
        finish();
        return;
      }
      return settleWebListAtEnd(list.current, finish);
    }
    // Native lists can report their content height in several batches (FlatList
    // virtualization, markdown/images, native content-position keeping). Pin
    // each pass and reveal only after the content height has held still, with a
    // short ceiling so a streaming reply never keeps the chat hidden.
    let disposed = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastHeight = -1;
    let stablePasses = 0;
    const startedAt = Date.now();
    const settle = () => {
      if (disposed || settled) return;
      if (!initialFollow.current) {
        settled = true;
        finish();
        return;
      }
      pinEnd(false);
      const { content, viewport } = metrics.current;
      if (content > 0 && viewport > 0 && content === lastHeight) stablePasses += 1;
      else {
        lastHeight = content;
        stablePasses = 0;
      }
      if (stablePasses >= NATIVE_INITIAL_SETTLE_PASSES || Date.now() - startedAt >= NATIVE_INITIAL_SETTLE_MAX_MS) {
        settled = true;
        finish();
        return;
      }
      timer = setTimeout(settle, NATIVE_INITIAL_SETTLE_STEP_MS);
    };
    settle();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
    };
  }, [platform, revealed, chat.loading, hasData, pinEnd]);

  useEffect(() => {
    if (!chat.loadingOlder) {
      // A page that added nothing above (all duplicates) leaves no anchor to apply.
      const timer = setTimeout(() => (olderAnchor.current = false), 500);
      return () => clearTimeout(timer);
    }
  }, [chat.loadingOlder]);

  // Sending a message jumps back to the bottom, like Paseo's bottom anchor on submit.
  useEffect(() => {
    const last = layout.items[layout.items.length - 1]?.row;
    const key = last?.key ?? null;
    const messageId = last?.kind === "user" ? (last.clientMessageId ?? last.messageId ?? null) : null;
    const sameOptimistic = Boolean(messageId && messageId === lastUserMessageId.current);
    if (key && key !== lastKey.current && last?.kind === "user" && lastKey.current !== null && !sameOptimistic) scrollToBottom(false);
    lastKey.current = key;
    if (messageId) lastUserMessageId.current = messageId;
    else if (last?.kind !== "user") lastUserMessageId.current = null;
  }, [layout.items, scrollToBottom]);

  // ---------------------------------------------------------------- find

  const [query, setQuery] = useState("");
  /** The current match's row key. */
  const [found, setFound] = useState<string | null>(null);
  /** Pages loaded so far looking for an older match; 0 when not looking. */
  const [olderPages, setOlderPages] = useState(0);
  const needle = findOpen ? query.trim().toLowerCase() : "";
  const matches = useMemo(() => findRows(layout.items, needle), [layout.items, needle]);
  const position = matches.findIndex((index) => layout.items[index]?.row.key === found);

  const reveal = (itemIndex: number) => {
    const item = layout.items[itemIndex];
    if (!item) return;
    stopInitialFollow();
    updateNearBottom(false);
    olderAnchor.current = false;
    if (scrollRetry.current.timer) clearTimeout(scrollRetry.current.timer);
    scrollRetry.current = { timer: null, attempts: 0 };
    setFound(item.row.key);
    // A first jump near the row; on the web the row then centres itself once it renders.
    list.current?.scrollToIndex({ index: inverted ? layout.items.length - 1 - itemIndex : itemIndex, animated: inverted, viewPosition: 0.3 });
  };

  // A new search starts at the newest match.
  useEffect(() => {
    setOlderPages(0);
    const newest = matches[matches.length - 1];
    if (newest === undefined) setFound(null);
    else reveal(newest);
  }, [needle]);

  useEffect(() => {
    if (findOpen) return;
    setQuery("");
    setFound(null);
  }, [findOpen]);

  const findOlder = () => {
    if (position > 0) reveal(matches[position - 1]!);
    else if (needle && chat.hasOlder && !olderPages) {
      setOlderPages(1);
      chat.loadOlder();
    }
  };
  const findNewer = () => {
    if (position >= 0 && position < matches.length - 1) reveal(matches[position + 1]!);
  };

  // Once an older page arrives, go to the closest older match, or look one page further (ten at most).
  useEffect(() => {
    if (!olderPages || chat.loadingOlder) return;
    const current = layout.items.findIndex((item) => item.row.key === found);
    const earlier = matches.filter((index) => current === -1 || index < current);
    if (earlier.length) {
      setOlderPages(0);
      reveal(earlier[earlier.length - 1]!);
    } else if (chat.hasOlder && olderPages < 10) {
      setOlderPages(olderPages + 1);
      chat.loadOlder();
    } else setOlderPages(0);
  }, [olderPages, chat.loadingOlder, layout.items]);

  // Saved messages can be many pages back. Keep the user informed and allow
  // another batch after 25 pages, rather than pretending an incomplete search failed.
  const [bookmarkHighlight, setBookmarkHighlight] = useState<string | null>(null);
  const [bookmarkPages, setBookmarkPages] = useState(0);
  const [bookmarkBudget, setBookmarkBudget] = useState(25);
  const bookmarkPage = useRef<string | null>(null);
  useEffect(() => { setBookmarkPages(0); setBookmarkBudget(25); bookmarkPage.current = null; }, [revealBookmark]);
  useEffect(() => {
    if (!revealBookmark || chat.loading || chat.loadingOlder || (!chat.agent && !chat.error)) return;
    const index = layout.items.findIndex((item) => item.row.key === revealBookmark.rowKey);
    if (index >= 0) {
      if (bookmarkMatchesRow(revealBookmark, layout.items[index]!.row)) {
        setBookmarkHighlight(revealBookmark.rowKey);
        reveal(index);
      } else toast.error(t("stream.savedChanged"));
      onRevealComplete?.();
      return;
    }
    if (chat.error) { bookmarkPage.current = null; return; }
    if (bookmarkPages >= bookmarkBudget) return;
    if (!chat.hasOlder) {
      toast.error(t("stream.savedGone"));
      onRevealComplete?.();
      return;
    }
    const first = chat.entries[0]?.seqStart;
    const marker = `${revealBookmark.rowKey}:${first ?? "empty"}`;
    if (bookmarkPage.current === marker) return;
    bookmarkPage.current = marker;
    setBookmarkPages((pages) => pages + 1);
    chat.loadOlder();
  }, [revealBookmark, chat.loading, chat.loadingOlder, chat.entries, chat.hasOlder, chat.error, layout.items, bookmarkPages, bookmarkBudget]);

  // ---------------------------------------------------------------- rows

  const context = useMemo<RowContext>(
    () => ({
      colors,
      theme,
      platform,
      compact,
      cwd: cwd ?? undefined,
      attachmentsFor: (row) => {
        const found = sentAttachments(row);
        return found.length > 0 ? found : EMPTY_ATTACHMENTS;
      },
      openChat: stableOpenChat,
      openBotChat: stableOpenBotChat,
      openInPaseo: stableOpenInPaseo,
      agentId,
      botId: botId ?? null,
      voice: canSpeak && voice ? voice.name : undefined,
      sendToAgent: stableSendToAgent,
      playAudio: stablePlayAudio,
      highlightKey: findOpen ? found : bookmarkHighlight,
      useDraft: stableUseDraft,
      quoteMessage: stableQuote,
      forkMessage: stableFork,
      bookmarkMessage: stableBookmark,
      bookmarkedRows,
    }),
    [colors, theme, platform, compact, cwd, agentId, botId, voice, findOpen, found, bookmarkedRows, bookmarkHighlight, stableOpenChat, stableOpenBotChat, stableOpenInPaseo, stableSendToAgent, stablePlayAudio, stableUseDraft, stableQuote, stableFork, stableBookmark],
  );

  // A bot that reads its replies aloud reads each one as it finishes, while its chat is open.
  const latestCopy = layout.auxiliaryFooter?.copy ?? "";
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !busy && voice?.readReplies && latestCopy) speak(latestCopy, latestCopy, voice.name);
    wasRunning.current = running;
  }, [busy, running, voice, latestCopy]);
  useEffect(() => () => stopSpeaking(), []);

  const renderItem = useCallback(({ item }: ListRenderItemInfo<StreamLayoutItem>) => <StreamItem item={item} context={context} typeVersion={typeVersion} />, [context, typeVersion]);

  const startedAt = chat.agent?.activeTurn?.startedAt;
  const auxiliary = useMemo(() => (
    <View>
      {running ? (
        <WorkingIndicator colors={colors} startedAt={startedAt} />
      ) : (
        <>
          {layout.auxiliaryFooter ? <CompletedTurnFooter colors={colors} footer={layout.auxiliaryFooter} voice={context.voice} tightBottom={waitingOn > 0} /> : null}
          {waitingOn > 0 ? <WaitingIndicator colors={colors} compactTop={Boolean(layout.auxiliaryFooter)} /> : null}
        </>
      )}
      {permissions.length > 0 ? (
        <View style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center", paddingHorizontal: 8 }}>
          <View style={{ gap: 12 }}>
            <View style={{ gap: 8 }}>
              {permissions.map((permission) => (
                <PermissionCard key={permission.id} colors={colors} permission={permission} api={api} agentId={agentId} compact={compact} botId={botId} cwd={cwd} />
              ))}
            </View>
          </View>
        </View>
      ) : null}
    </View>
  ), [running, colors, startedAt, layout.auxiliaryFooter, context.voice, waitingOn, permissions, api, agentId, compact, botId, cwd]);

  const olderSpinner = chat.loadingOlder ? (
    <View style={{ paddingVertical: 12, alignItems: "center" }}>
      <ActivityIndicator size="small" color={colors.foregroundMuted} />
    </View>
  ) : null;

  return (
    <View
      style={{ flex: 1, backgroundColor: colors.surface0 }}
      {...(platform === "web" ? {
        onWheel: stopInitialFollow,
        onTouchStart: stopInitialFollow,
        onPointerDown: stopInitialFollow,
        onKeyDown: (event: { key?: string; nativeEvent?: { key?: string } }) => {
          if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key ?? event.nativeEvent?.key ?? "")) stopInitialFollow();
        },
      } : {})}
    >
      {projection?.hasDetails && !revealBookmark && !permissions.length && chat.agent?.status !== "error" ? (
        <View style={{ alignSelf: "center", paddingVertical: 4 }}>
          <SecondaryButton colors={colors} label={expanded ? t("stream.hideRunDetails") : t("stream.showRunDetails")} onPress={() => setDetailsFor(expanded ? null : agentId)} />
        </View>
      ) : null}
      {revealBookmark ? <View style={{ padding: 10, gap: 8, flexDirection: "row", flexWrap: "wrap", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Text style={{ flex: 1, minWidth: 160, color: colors.foregroundMuted, fontSize: ui(13) }}>{chat.error ? t("stream.savedLoadFailed") : bookmarkPages >= bookmarkBudget ? t("stream.searchedPages", { pages: bookmarkPages }) : t("stream.findingSaved")}</Text>
        {bookmarkPages >= bookmarkBudget ? <SecondaryButton colors={colors} label={t("stream.keepLooking")} onPress={() => setBookmarkBudget((value) => value + 25)} /> : null}
        <SecondaryButton colors={colors} label={t("common.cancel")} onPress={() => onRevealComplete?.()} />
      </View> : null}
      {findOpen ? (
        <FindBar
          colors={colors}
          query={query}
          position={position + 1}
          total={matches.length}
          busy={olderPages > 0}
          onQuery={setQuery}
          onOlder={findOlder}
          onNewer={findNewer}
          onClose={() => onCloseFind?.()}
        />
      ) : null}
      <FlatList
        ref={list}
        data={data}
        extraData={typeVersion}
        inverted={inverted}
        keyExtractor={(item) => item.row.key}
        renderItem={renderItem}
        ListHeaderComponent={inverted ? auxiliary : olderSpinner}
        ListFooterComponent={inverted ? olderSpinner : auxiliary}
        style={{ flex: 1, opacity: revealed ? 1 : 0 }}
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: compact ? 12 : 16,
          ...(platform === "web" ? { paddingTop: 16, paddingBottom: 16 } : { paddingVertical: 0 }),
          justifyContent: platform === "android" ? "flex-end" : "flex-start",
        }}
        onScroll={onScroll}
        onScrollBeginDrag={platform === "web" ? undefined : stopInitialFollow}
        scrollEventThrottle={16}
        onContentSizeChange={onContentSizeChange}
        onLayout={onLayout}
        maintainVisibleContentPosition={platform === "ios" && revealed ? { minIndexForVisible: 0, autoscrollToTopThreshold: 0 } : undefined}
        initialNumToRender={inverted ? BASE_INITIAL_NUM_TO_RENDER : webInitialNumToRender(data.length)}
        maxToRenderPerBatch={inverted ? undefined : 30}
        windowSize={10}
        removeClippedSubviews={false}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          // Rows outside the rendered window: jump near it, then land on it once it renders.
          list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
          if (scrollRetry.current.timer) clearTimeout(scrollRetry.current.timer);
          if (scrollRetry.current.attempts >= 3) return;
          scrollRetry.current.attempts += 1;
          scrollRetry.current.timer = setTimeout(() => list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.3 }), 100);
        }}
        onFocus={platform === "android" ? onInputFocus : undefined}
        onBlur={platform === "android" ? () => { focusedInput.current = null; } : undefined}
        keyboardShouldPersistTaps={platform === "android" ? "always" : "handled"}
        keyboardDismissMode={chatKeyboardDismissMode(platform)}
        showsVerticalScrollIndicator
      />
      <ScrollToBottomButton colors={colors} visible={revealed && !nearBottom && data.length > 0} onPress={() => scrollToBottom(true)} />
      {chat.error && !chat.loading ? <SyncErrorCallout colors={colors} retrying={chat.retrying} onRetry={chat.retry} /> : null}
      {chat.agent?.archivedAt ? <ArchivedCallout colors={colors} compact={compact} /> : null}
      {chat.loading || (!inverted && hadLoadingSpinner.current && !revealed && hasData) ? (
        <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.surface0, alignItems: "center", justifyContent: "center", zIndex: 40 }}>
          <ActivityIndicator size="large" color={colors.foregroundMuted} />
        </View>
      ) : null}
    </View>
  );
}

/** A row renders again only when its layout item (or the type scale) changes. */
const StreamItem = memo(function StreamItem({ item, context, typeVersion }: { item: StreamLayoutItem; context: RowContext; typeVersion: number }) {
  return (
    <>
      {/* Rows read Paseo's font sizes while rendering; a size change remounts them. */}
      <RowFrame key={typeVersion} gapBelow={item.gapBelow} highlight={context.highlightKey === item.row.key ? context.colors.surface2 : undefined}>
        <RowContent row={item.row} context={context} compactBottom={item.compactBottom} />
      </RowFrame>
      {item.footer ? <CompletedTurnFooter colors={context.colors} footer={item.footer} voice={context.voice} /> : null}
    </>
  );
});

/** view.tsx scroll-to-bottom: 48 round surface2 button with ChevronDown 24, fading in and out. */
function ScrollToBottomButton({ colors, visible, onPress }: { colors: Colors; visible: boolean; onPress(): void }) {
  const opacity = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) setMounted(true);
    if (Platform.OS === "android") {
      opacity.setValue(visible ? 1 : 0);
      if (!visible) setMounted(false);
      return;
    }
    const animation = Animated.timing(opacity, { toValue: visible ? 1 : 0, duration: 200, useNativeDriver: Platform.OS !== "web" });
    animation.start(({ finished }) => finished && !visible && setMounted(false));
    return () => animation.stop();
  }, [visible, opacity]);
  const t = useStrings(chatStrings);
  if (!mounted) return null;
  const tokens = nativeTokens(colors);
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: 16, alignItems: "center" }}>
      <Animated.View style={{ opacity }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("stream.scrollToBottom")}
          {...tooltip(t("stream.scrollToBottom"))}
          onPress={onPress}
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: colors.surface2,
            alignItems: "center",
            justifyContent: "center",
            shadowColor: tokens.dark ? "rgba(0, 0, 0, 0.25)" : "rgba(0, 0, 0, 0.02)",
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: tokens.dark ? 4 : 8,
            shadowOpacity: 1,
            elevation: 2,
          }}
        >
          <Icon name="ChevronDown" size={24} color={colors.foreground} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

/** agent-panel.tsx TimelineSyncErrorCallout. */
function SyncErrorCallout({ colors, retrying, onRetry }: { colors: Colors; retrying: boolean; onRetry(): void }) {
  const t = useStrings(chatStrings);
  return (
    <View style={{ width: "100%", alignItems: "center", paddingHorizontal: 16, paddingTop: 8 }}>
      <View style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            backgroundColor: colors.surface1,
            borderWidth: 1,
            borderColor: colors.statusDanger,
            borderRadius: 16,
            paddingVertical: 8,
            paddingHorizontal: 16,
          }}
        >
          <Text style={{ color: colors.foregroundMuted, fontSize: ui(14) }}>{t("stream.refreshFailed")}</Text>
          <SecondaryButton colors={colors} label={retrying ? t("common.retrying") : t("common.retry")} disabled={retrying} onPress={onRetry} />
        </View>
      </View>
    </View>
  );
}

/**
 * archived-agent-callout.tsx. Paseo pairs it with an Unarchive button; the
 * plugin API can't unarchive an agent, so the callout only says so.
 */
function ArchivedCallout({ colors, compact }: { colors: Colors; compact: boolean }) {
  const t = useStrings(chatStrings);
  return (
    <View style={{ width: "100%", alignItems: "center", paddingHorizontal: 16, paddingTop: 16 }}>
      <View style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            backgroundColor: colors.surface1,
            borderWidth: 1,
            borderColor: nativeTokens(colors).borderAccent,
            borderRadius: 16,
            paddingVertical: compact ? 12 : 16,
            paddingHorizontal: compact ? 16 : 24,
          }}
        >
          <Text style={{ color: colors.foregroundMuted, fontSize: ui(14) }}>{t("stream.archived")}</Text>
        </View>
      </View>
    </View>
  );
}

export type { StreamRow };
