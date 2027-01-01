import { ROUTINE_LABEL } from "../shared/chat";
import type { PaseoAgent, PaseoApi } from "./paseo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { interactionRestoreRpc } from "../shared/interaction";
import { mergeEntries } from "./chat/stream/model";
import { tr } from "./i18n";
import { surfaceStrings } from "./i18n/surface";

type AgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;
type TimelinePage = Awaited<ReturnType<AgentHandle["timeline"]["refetch"]>>;
export type ChatEntry = TimelinePage["entries"][number];
type Cursor = NonNullable<TimelinePage["endCursor"]>;

export interface PendingUserMessage {
  messageId: string;
  text: string;
  timestamp: string;
}

interface StoredPendingUserMessage extends PendingUserMessage {
  seq: number;
  afterSeq: number;
  api: PaseoApi | null;
  agentId: string;
}

const PENDING_TIMESTAMP_SKEW_MS = 5_000;
const PENDING_SEQ_OFFSET = 1_000_000;


/** Matches pending optimistic user messages against confirmed timeline entries (1:1). */
export function filterPendingMessages<T extends PendingUserMessage & { afterSeq?: number }>(
  pending: readonly T[],
  entries: readonly ChatEntry[],
): T[] {
  if (pending.length === 0 || entries.length === 0) return pending as T[];
  const matchedEntries = new Set<number>();
  const matchedPending = new Set<number>();

  // First pass: exact client/server message id matches.
  pending.forEach((item, pendingIndex) => {
    const entryIndex = entries.findIndex(
      (entry, idx) =>
        !matchedEntries.has(idx) &&
        entry.item.type === "user_message" &&
        (entry.item.clientMessageId === item.messageId || entry.item.messageId === item.messageId),
    );
    if (entryIndex >= 0) {
      matchedEntries.add(entryIndex);
      matchedPending.add(pendingIndex);
    }
  });

  // Second pass: 1:1 text + timestamp fallback for providers that drop clientMessageId.
  pending.forEach((item, pendingIndex) => {
    if (matchedPending.has(pendingIndex)) return;
    const trimmed = item.text.trim();
    const sentAt = Date.parse(item.timestamp);
    if (!trimmed || !Number.isFinite(sentAt)) return;
    const entryIndex = entries.findIndex((entry, idx) => {
      if (matchedEntries.has(idx) || entry.item.type !== "user_message") return false;
      if (item.afterSeq !== undefined && entry.seqEnd <= item.afterSeq) return false;
      if (typeof entry.item.clientMessageId === "string" && entry.item.clientMessageId) return false;
      if (String(entry.item.text ?? "").trim() !== trimmed) return false;
      const entryAt = Date.parse(entry.timestamp);
      return Number.isFinite(entryAt) && entryAt >= sentAt - PENDING_TIMESTAMP_SKEW_MS;
    });
    if (entryIndex >= 0) {
      matchedEntries.add(entryIndex);
      matchedPending.add(pendingIndex);
    }
  });

  if (matchedPending.size === 0) return pending as T[];
  return pending.filter((_item, idx) => !matchedPending.has(idx));
}

function appendPendingEntries(
  entries: ChatEntry[],
  pending: readonly StoredPendingUserMessage[],
  provider: string,
): ChatEntry[] {
  const remaining = filterPendingMessages(pending, entries);
  if (remaining.length === 0) return entries;
  const synthetic = remaining.map(
    (item): ChatEntry => ({
      provider,
      seqStart: item.seq,
      seqEnd: item.seq,
      sourceSeqRanges: [{ startSeq: item.seq, endSeq: item.seq }],
      collapsed: [],
      timestamp: item.timestamp,
      item: {
        type: "user_message",
        text: item.text,
        clientMessageId: item.messageId,
      },
    }),
  );
  return [...entries, ...synthetic];
}

export interface ChatState {
  entries: ChatEntry[];
  agent: PaseoAgent | null;
  /** The first page hasn't arrived yet. */
  loading: boolean;
  /** The last timeline sync failed; `retry()` tries again. */
  error: string | null;
  /** Older history exists before the first entry we hold. */
  hasOlder: boolean;
  loadingOlder: boolean;
  retrying: boolean;
  /** Loads the previous page of history (Paseo pages 40 projected items). */
  loadOlder(): void;
  retry(): void;
  /** Shows an outgoing user message immediately until the daemon echoes it back. */
  addPendingMessage?(targetAgentId: string, message: PendingUserMessage): void;
  /** Removes a pending optimistic message (for example when send fails). */
  removePendingMessage?(targetAgentId: string, messageId: string): void;
  /** Triggers an immediate incremental timeline refresh without waiting for debounce/poll. */
  syncNow?(): void;
}

/** Paseo's TIMELINE_FETCH_PAGE_SIZE (timeline/timeline-fetch-policy.ts). */
const TIMELINE_PAGE_SIZE = 40;

/**
 * Live events drive the sync, but a host can stop delivering them (#35). An open chat
 * also reads what's new on this beat; with nothing new that's one empty "after" page.
 */
export const CHAT_POLL_MS = 3_000;
/** A timeline subscription that failed releases itself; listen again after this. */
const RESUBSCRIBE_MS = 2_000;

/** A chat's whole timeline, oldest first, page by page (a transcript needs all of it). */
export async function fullTimeline(api: PaseoApi, agentId: string): Promise<ChatEntry[]> {
  const handle = api.agents.ref(agentId);
  let page = await handle.timeline.refetch({ direction: "tail", projection: "projected", limit: 200 });
  if (page.error) throw new Error(page.error);
  let entries = page.entries;
  for (let pages = 0; pages < 100 && page.hasOlder && page.startCursor; pages++) {
    page = await handle.timeline.refetch({ direction: "before", cursor: page.startCursor, projection: "projected", limit: 200 });
    if (page.error) throw new Error(page.error);
    if (page.entries.length === 0) break;
    entries = mergeEntries(entries, page.entries);
  }
  return entries;
}

/** What a chat showed when it was last open, so switching back paints at once. */
export interface CachedChat {
  entries: ChatEntry[];
  agent: PaseoAgent | null;
  hasOlder: boolean;
  startCursor: Cursor | null;
  endCursor: Cursor | null;
}

/** Chats kept per host connection; the oldest goes first. */
const CACHE_LIMIT = 24;
const chatCache = new WeakMap<object, Map<string, CachedChat>>();

function cacheFor(api: PaseoApi): Map<string, CachedChat> {
  let cache = chatCache.get(api);
  if (!cache) chatCache.set(api, (cache = new Map()));
  return cache;
}

function remember(api: PaseoApi, agentId: string, chat: CachedChat): void {
  const cache = cacheFor(api);
  cache.delete(agentId);
  cache.set(agentId, chat);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
}

/** The cached chat, if any; exported for tests. */
export function cachedChat(api: PaseoApi, agentId: string): CachedChat | null {
  return chatCache.get(api)?.get(agentId) ?? null;
}

/**
 * How much history a chat keeps once it's switched away from. Well under Stream's
 * WEB_INITIAL_RENDER_CAP, so switching back renders every row at once and paints at
 * the bottom instead of visibly scrolling there as later batches render (#110).
 */
export const CACHED_CHAT_WINDOW = TIMELINE_PAGE_SIZE * 2;

/**
 * Drops loaded history older than the recent window, starting at a prompt where one
 * falls inside it (the tail sync restores whole turns). Older history still loads on demand.
 */
export function trimCachedChat(chat: CachedChat): CachedChat {
  if (chat.entries.length <= CACHED_CHAT_WINDOW || !chat.startCursor) return chat;
  const boundary = chat.entries.length - CACHED_CHAT_WINDOW;
  const prompt = chat.entries.findIndex((entry, index) => index >= boundary && entry.item.type === "user_message");
  const start = prompt >= 0 ? prompt : boundary;
  const entries = chat.entries.slice(start);
  return { ...chat, entries, hasOlder: true, startCursor: { ...chat.startCursor, seq: entries[0]!.seqStart } };
}

/** The cached chat as it should open when switching to it: trimmed to the recent window, in place. */
function openCachedChat(api: PaseoApi, agentId: string): CachedChat | null {
  const cache = chatCache.get(api);
  const chat = cache?.get(agentId);
  if (!cache || !chat) return null;
  const trimmed = trimCachedChat(chat);
  if (trimmed !== chat) cache.set(agentId, trimmed);
  return trimmed;
}

const noop = () => {};
const EMPTY: ChatState = { entries: [], agent: null, loading: false, error: null, hasOlder: false, loadingOlder: false, retrying: false, loadOlder: noop, retry: noop };

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isPermanentAgentError(text: string): boolean {
  return /agent not found|agentnotfounderror/i.test(text);
}

interface ScopedChatState {
  api: PaseoApi | null;
  agentId: string | null;
  state: ChatState;
}

function initialChatState(api: PaseoApi | null, agentId: string | null): ChatState {
  if (!api || !agentId) return EMPTY;
  const cached = openCachedChat(api, agentId);
  return cached ? { ...EMPTY, entries: cached.entries, agent: cached.agent, hasOlder: cached.hasOlder } : { ...EMPTY, loading: true };
}

/**
 * Live chat state for one agent, synced the way Paseo's timeline sync does it:
 * the tail page once, then only what's new ("after" the end cursor) on each live
 * event, merged by the projected entry's first seq. Older pages load on demand.
 */
export function useChat(api: PaseoApi | null, agentId: string | null, restoreCards = true, active = true): ChatState {
  const restore = useRpc(interactionRestoreRpc);
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const [scoped, setScoped] = useState<ScopedChatState>(() => ({ api, agentId, state: initialChatState(api, agentId) }));
  const latestScoped = useRef(scoped);
  latestScoped.current = scoped;
  const scope = useRef<{ api: PaseoApi | null; agentId: string | null }>({ api, agentId });
  const actions = useRef<{ api: PaseoApi | null; agentId: string | null; loadOlder(): void; retry(): void; syncNow(): void }>({ api: null, agentId: null, loadOlder: noop, retry: noop, syncNow: noop });
  // Keep the queue current even if React batches a send and its rejection.
  const queue = useRef<StoredPendingUserMessage[]>([]);
  const [messages, setMessages] = useState(queue.current);
  const updatePending = useCallback((id: string, change: (list: StoredPendingUserMessage[]) => StoredPendingUserMessage[]) => {
    const matches = (item: StoredPendingUserMessage) => item.api === api && item.agentId === id;
    const list = queue.current.filter(matches);
    const next = change(list);
    if (next === list) return;
    queue.current = [...queue.current.filter((item) => !matches(item)), ...next];
    setMessages(queue.current);
  }, [api]);
  const prunePending = useCallback((id: string, entries: ChatEntry[]) => {
    if (!queue.current.length) return;
    updatePending(id, (list) => {
      const remaining = filterPendingMessages(list, entries);
      if (remaining === list) return list;
      // An ID-less echo can confirm only one send, including on subsequent polls.
      const through = entries.at(-1)?.seqEnd ?? -1;
      return remaining.map((item) => ({ ...item, afterSeq: Math.max(item.afterSeq, through) }));
    });
  }, [updatePending]);

  useEffect(() => {
    const setState = (next: ChatState | ((current: ChatState) => ChatState)) => {
      const prev = latestScoped.current;
      const same = prev.api === api && prev.agentId === agentId;
      const base = same ? prev.state : initialChatState(api, agentId);
      const state = typeof next === "function" ? next(base) : next;
      if (same && state === prev.state) return;
      const updated = { api, agentId, state };
      latestScoped.current = updated;
      setScoped(updated);
    };
    if (!api || !agentId) {
      scope.current = { api, agentId };
      const nextScoped = { api, agentId, state: EMPTY };
      latestScoped.current = nextScoped;
      setScoped(nextScoped);
      actions.current = { api: null, agentId: null, loadOlder: noop, retry: noop, syncNow: noop };
      return;
    }
    const sameScope = scope.current.api === api && scope.current.agentId === agentId;
    scope.current = { api, agentId };
    if (!active) {
      actions.current = { api, agentId, loadOlder: noop, retry: noop, syncNow: noop };
      return;
    }
    // A chat seen before shows its recent window while the tail sync refreshes it. The
    // same chat coming back to the foreground keeps everything it had loaded.
    const cached = sameScope ? cachedChat(api, agentId) : openCachedChat(api, agentId);
    if (!sameScope) setScoped({ api, agentId, state: initialChatState(api, agentId) });
    const handle = api.agents.ref(agentId);
    let disposed = false;
    let endCursor: Cursor | null = cached?.endCursor ?? null;
    let startCursor: Cursor | null = cached?.startCursor ?? null;
    let busy = false;
    let queued: "tail" | "after" | null = null;
    let olderBusy = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let permanentError = false;
    // The first tail read after switching back must not roll the cached chat back (#35).
    let keepNewer = !!cached;
    let entries: ChatEntry[] = cached?.entries ?? [];
    let hasOlder = cached?.hasOlder ?? false;
    let agent: PaseoAgent | null = cached?.agent ?? null;
    const save = () => remember(api, agentId, { entries, agent, hasOlder, startCursor, endCursor });

    const agentFrom = (page: TimelinePage, current: PaseoAgent | null) => (page.agent as PaseoAgent | null) ?? handle.current() ?? current;

    // Replacement notifications invalidate sequence identities, not the reader's
    // history window. Rebuild that window before committing it so a 40-item tail
    // cannot erase loaded prompts or answers. Include the first visible prompt
    // on daemons that don't support whole-turn pagination yet.
    const restoreWindow = async (tail: TimelinePage): Promise<TimelinePage> => {
      let result = tail;
      const oldest = startCursor && startCursor.epoch === tail.startCursor?.epoch ? startCursor.seq : null;
      const count = Math.max(entries.length, tail.entries.length);
      while (!disposed && result.startCursor && result.entries.length > 0) {
        const first = result.entries[0]!;
        const covered = oldest !== null ? first.seqStart <= oldest : result.entries.length >= count;
        if (covered) {
          const boundary = oldest !== null
            ? result.entries.findLastIndex((entry) => entry.seqStart <= oldest)
            : result.entries.length - count;
          const prompt = result.entries.findLastIndex((entry, index) => index <= boundary && entry.item.type === "user_message");
          if (prompt >= 0) {
            result = { ...result, entries: result.entries.slice(prompt), startCursor: { ...result.startCursor, seq: result.entries[prompt]!.seqStart }, hasOlder: result.hasOlder || prompt > 0 };
            break;
          }
        }
        if (!result.hasOlder) break;
        const before = result.startCursor;
        const older = await handle.timeline.refetch({ direction: "before", cursor: before, projection: "projected", limit: TIMELINE_PAGE_SIZE });
        if (older.error) throw new Error(older.error);
        if (older.reset || older.staleCursor || older.gap || older.startCursor?.epoch !== before.epoch) {
          throw new Error(tr(surfaceStrings, "chat.historyChanged"));
        }
        if (!older.entries.length) break;
        if (!older.startCursor || older.startCursor.seq >= before.seq) throw new Error(tr(surfaceStrings, "chat.historyStuck"));
        result = { ...result, entries: mergeEntries(result.entries, older.entries), startCursor: older.startCursor, hasOlder: older.hasOlder };
      }
      return result;
    };

    const sync = async (mode: "tail" | "after"): Promise<void> => {
      if (busy || olderBusy) {
        if (queued !== "tail") queued = mode;
        return;
      }
      busy = true;
      try {
        let recoveryError: string | null = null;
        if (restoreCards && mode === "tail") {
          try { await restoreRef.current({ agentId }); }
          catch (error) { recoveryError = tr(surfaceStrings, "chat.restoreCardsError", { error: message(error) }); }
          if (disposed) return;
        }
        let replace = mode === "tail" || endCursor === null;
        for (let pages = 0; pages < 25 && !disposed; pages++) {
          let page = replace
            ? await handle.timeline.refetch({ direction: "tail", projection: "projected", limit: TIMELINE_PAGE_SIZE })
            : await handle.timeline.refetch({ direction: "after", cursor: endCursor!, projection: "projected", limit: TIMELINE_PAGE_SIZE });
          if (disposed) return;
          if (page.error) throw new Error(page.error);
          // A host can serve a tail older than what this chat already showed. Keep what we have
          // and add what the page holds; the next live event or poll reads on from our cursor.
          const behind = replace && keepNewer && !page.reset && !page.staleCursor && !page.gap
            && !!endCursor && !!page.endCursor && page.endCursor.epoch === endCursor.epoch && page.endCursor.seq < endCursor.seq;
          keepNewer = false;
          if (behind) {
            entries = mergeEntries(entries, page.entries);
            agent = agentFrom(page, agent);
            save();
            prunePending(agentId, entries);
            setState((current) => {
              const nextAgent = agentFrom(page, current.agent);
              if (current.entries === entries && current.agent === nextAgent && !current.loading && current.error === recoveryError && !current.retrying) return current;
              return { ...current, entries, agent: nextAgent, loading: false, error: recoveryError, retrying: false };
            });
            break;
          }
          // A new epoch or a gap means our cursor no longer lines up: the page is a fresh tail.
          const reset = replace || page.reset || page.staleCursor || page.gap;
          if (reset) page = await restoreWindow(page);
          if (disposed) return;
          if (reset) {
            startCursor = page.startCursor;
            endCursor = page.endCursor;
          } else if (page.endCursor) endCursor = page.endCursor;
          entries = reset ? page.entries : mergeEntries(entries, page.entries);
          if (reset) hasOlder = page.hasOlder;
          agent = agentFrom(page, agent);
          save();
          prunePending(agentId, entries);
          setState((current) => {
            const nextAgent = agentFrom(page, current.agent);
            const nextHasOlder = reset ? page.hasOlder : current.hasOlder;
            if (current.entries === entries && current.agent === nextAgent && !current.loading && current.error === recoveryError && !current.retrying && current.hasOlder === nextHasOlder) {
              return current;
            }
            return {
              ...current,
              entries,
              agent: nextAgent,
              loading: false,
              error: recoveryError,
              retrying: false,
              hasOlder: nextHasOlder,
            };
          });
          if (!page.hasNewer || page.entries.length === 0) break;
          replace = false;
        }
      } catch (error) {
        const text = message(error);
        if (!disposed) {
          if (isPermanentAgentError(text)) permanentError = true;
          setState((current) => ({ ...current, loading: false, retrying: false, error: text }));
        }
      } finally {
        busy = false;
        if (queued && !disposed) {
          const next = queued;
          queued = null;
          void sync(next);
        }
      }
    };

    const schedule = () => {
      if (timer || permanentError) return;
      timer = setTimeout(() => {
        timer = null;
        if (!permanentError) void sync("after");
      }, 80);
    };

    const loadOlder = () => {
      if (busy || olderBusy || !startCursor || disposed) return;
      olderBusy = true;
      const before = startCursor;
      setState((current) => (current.hasOlder ? { ...current, loadingOlder: true } : current));
      void handle.timeline
        .refetch({ direction: "before", cursor: before, projection: "projected", limit: TIMELINE_PAGE_SIZE,
          // A scheduled turn's prompt carries its delivery mode, including on older pages.
          ...(agent?.labels?.[ROUTINE_LABEL] ? { wholeTurns: true } : {}) })
        .then((page) => {
          if (disposed) return;
          if (endCursor?.epoch !== before.epoch) {
            setState((current) => ({ ...current, loadingOlder: false }));
            return;
          }
          if (page.error) throw new Error(page.error);
          if (page.staleCursor || page.reset || page.gap || (page.startCursor && page.startCursor.epoch !== before.epoch)) {
            setState((current) => ({ ...current, loadingOlder: false }));
            void sync("tail");
            return;
          }
          if (page.startCursor) startCursor = page.startCursor;
          entries = mergeEntries(entries, page.entries);
          hasOlder = page.hasOlder && page.entries.length > 0;
          save();
          setState((current) => ({
            ...current,
            entries,
            hasOlder: page.hasOlder && page.entries.length > 0,
            loadingOlder: false,
          }));
        })
        .catch((error: unknown) => {
          if (!disposed) setState((current) => ({ ...current, loadingOlder: false, error: message(error) }));
        })
        .finally(() => {
          olderBusy = false;
          if (queued && !disposed) {
            const next = queued;
            queued = null;
            void sync(next);
          }
        });
    };

    const syncNow = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (!permanentError) void sync("after");
    };

    const retry = () => {
      permanentError = false;
      setState((current) => ({ ...current, retrying: true }));
      void sync("tail");
    };

    actions.current = { api, agentId, loadOlder, retry, syncNow };

    let stopTimeline: (() => void) | null = null;
    let resubscribe: ReturnType<typeof setTimeout> | null = null;
    const listen = () => {
      stopTimeline = handle.timeline.subscribe((event) => {
        if (permanentError) return;
        const kind = (event as { event?: { type?: string } }).event?.type;
        if (kind === "replacement") void sync("tail");
        else if (kind === "error") {
          // The subscription has released itself; without a new one the chat would freeze.
          stopTimeline = null;
          if (disposed || resubscribe || permanentError) return;
          resubscribe = setTimeout(() => {
            resubscribe = null;
            if (disposed || permanentError) return;
            listen();
            schedule();
          }, RESUBSCRIBE_MS);
        } else schedule();
      });
    };
    listen();
    void sync(endCursor ? "after" : "tail");
    const poll = setInterval(() => {
      if (!disposed && !busy && !olderBusy && !permanentError) schedule();
    }, CHAT_POLL_MS);
    const unsubscribeAgent = handle.subscribe(() => {
      const snapshot = handle.current();
      if (!snapshot || disposed) return;
      agent = snapshot;
      save();
      setState((current) => (current.agent === snapshot ? current : { ...current, agent: snapshot }));
    });
    void handle
      .refresh()
      .then((result) => {
        if (!result || disposed) return;
        agent = result.agent;
        save();
        setState((current) => (current.agent === result.agent ? current : { ...current, agent: result.agent }));
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      if (resubscribe) clearTimeout(resubscribe);
      clearInterval(poll);
      stopTimeline?.();
      unsubscribeAgent();
    };
  }, [api, agentId, restoreCards, active]);

  const loadOlder = useCallback(() => {
    if (actions.current.api === api && actions.current.agentId === agentId) actions.current.loadOlder();
  }, [api, agentId]);
  const retry = useCallback(() => {
    if (actions.current.api === api && actions.current.agentId === agentId) actions.current.retry();
  }, [api, agentId]);
  const syncNow = useCallback(() => {
    if (actions.current.api === api && actions.current.agentId === agentId) actions.current.syncNow();
  }, [api, agentId]);
  const addPendingMessage = useCallback((targetAgentId: string, message: PendingUserMessage) => {
    updatePending(targetAgentId, (existing) => {
      if (existing.some((entry) => entry.messageId === message.messageId)) return existing;
      const baseEntries = latestScoped.current.api === api && latestScoped.current.agentId === targetAgentId
        ? latestScoped.current.state.entries
        : (api ? cachedChat(api, targetAgentId)?.entries ?? [] : []);
      const afterSeq = baseEntries.at(-1)?.seqEnd ?? -1;
      const seq = Math.max(afterSeq + PENDING_SEQ_OFFSET, existing.at(-1)?.seq ?? 0) + 1;
      return [...existing, { ...message, seq, afterSeq, api, agentId: targetAgentId }];
    });
  }, [api, updatePending]);
  const removePendingMessage = useCallback((targetAgentId: string, messageId: string) => {
    updatePending(targetAgentId, (list) => list.filter((item) => item.messageId !== messageId));
  }, [updatePending]);
  const state = scoped.api === api && scoped.agentId === agentId ? scoped.state : initialChatState(api, agentId);
  const pending = useMemo(() => messages.filter((item) => item.api === api && item.agentId === agentId), [messages, api, agentId]);
  const entries = useMemo(() => {
    if (!pending || pending.length === 0) return state.entries;
    const provider = state.entries[state.entries.length - 1]?.provider ?? state.agent?.provider ?? "unknown";
    return appendPendingEntries(state.entries, pending, provider);
  }, [state.entries, state.agent?.provider, pending]);
  return { ...state, entries, loadOlder, retry, addPendingMessage, removePendingMessage, syncNow };
}
