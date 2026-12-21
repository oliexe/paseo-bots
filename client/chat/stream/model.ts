// Pure stream model: timeline entries → display rows → layout (gaps, turn
// footers, assistant padding). Mirrors Paseo's agent-stream/layout.ts,
// agent-stream/spacing.ts, agent-stream/turn-membership.ts and
// timeline/turn-time.ts. No React or React Native here, so it's unit tested.

import { z } from "zod";
import { segmentMessage } from "paseo-plugin-genui/shared/segment";
import {
  deriveTaskActivities,
  extractTaskEntriesFromToolCall,
  isHiddenTaskTool,
  isHiddenToolCall,
  taskStatus,
  type TaskActivity,
  type TaskEntry,
  type ToolCallDetail,
  type ToolCallStatus,
} from "../../../shared/tools";
import { ROUTINE_RUN_CARD, RoutineRunCardSchema, type RoutineRunCard } from "../../../shared/rpc";
import { PLUGIN_ID } from "../../../shared/version";
import { botToolName } from "../../../shared/bot-tools";
import { INTERACTION_CARD, InteractionSchema, interactionIdOf, interactionReplySummary, interactionSearchText, type Interaction } from "../../../shared/interaction";
import { HANDOFF_CARD, HandoffCardSchema, handoffSearchText, type HandoffCard } from "../../../shared/handoff";
import { appSignIns } from "../../../shared/apps";
import { proposalIdOf } from "../../../shared/proposals";
import { extractToolSources } from "../../../shared/tool-results";
import { foreignPluginCard, pluginItemSearchText, type PluginItemCard } from "./plugin-items";

/** The fields of a projected timeline entry the stream reads. */
export interface StreamEntry {
  provider: string;
  item: { type: string; [key: string]: unknown };
  turnId?: string;
  timestamp: string;
  seqStart: number;
  seqEnd: number;
}

interface RowBase {
  /** Stable across streaming: the entry's first seq, or the tool call id. */
  key: string;
  turnId?: string;
  timestamp: number;
}

export type ToolStreamRow = RowBase & {
  kind: "tool";
  name: string;
  status: ToolCallStatus;
  error: unknown;
  detail: ToolCallDetail;
  metadata?: Record<string, unknown>;
};

export type StreamRow =
  | (RowBase & { kind: "user"; text: string; messageId?: string; clientMessageId?: string; cardReply?: string })
  | (RowBase & { kind: "assistant"; text: string; phase: "streaming" | "complete" })
  | (RowBase & { kind: "thought"; text: string; loading: boolean })
  | ToolStreamRow
  | (RowBase & { kind: "tool-group"; tools: ToolStreamRow[] })
  | (RowBase & { kind: "speak"; text: string })
  | (RowBase & { kind: "todo"; items: TaskEntry[]; activity: TaskActivity })
  | (RowBase & { kind: "notification"; level: "info" | "warning" | "error"; message: string })
  | (RowBase & { kind: "compaction"; status: "loading" | "completed"; trigger?: "auto" | "manual"; preTokens?: number })
  | (RowBase & { kind: "routine-run"; card: RoutineRunCard })
  | (RowBase & { kind: "interaction"; card: Interaction })
  | (RowBase & { kind: "handoff"; card: HandoffCard })
  | (RowBase & { kind: "plugin-item"; card: PluginItemCard })
  | (RowBase & { kind: "genui"; language: "ui" | "app"; code: string; complete: boolean; fenceIndex: number; messageId?: string });

export interface TurnFooterInfo {
  /** Key of the assistant row the footer belongs to. */
  key: string;
  /** The response's assistant text, for the copy button. */
  copy: string;
  completedAt: number | null;
  durationMs: number | null;
}

export interface StreamLayoutItem {
  row: StreamRow;
  gapBelow: number;
  /** Assistant rows drop their bottom padding when a footer follows. */
  compactBottom: boolean;
  footer: TurnFooterInfo | null;
}

export interface StreamLayout {
  items: StreamLayoutItem[];
  /** Footer of the latest response, rendered after the list when no turn is running. */
  auxiliaryFooter: TurnFooterInfo | null;
}

const EMPTY: never[] = [];

const parsedHandoffs = new WeakMap<object, HandoffCard | null>();
const parsedInteractions = new WeakMap<object, Interaction | null>();
const parsedRoutineRuns = new WeakMap<object, RoutineRunCard | null>();
const parsedForeignCards = new WeakMap<object, PluginItemCard | null>();

function cachedParse<T>(cache: WeakMap<object, T | null>, key: unknown, parse: () => T | null): T | null {
  if (typeof key !== "object" || key === null) return parse();
  if (cache.has(key)) return cache.get(key) ?? null;
  const value = parse();
  cache.set(key, value);
  return value;
}

function parseInteraction(data: unknown): Interaction | null {
  return cachedParse(parsedInteractions, data, () => {
    const parsed = InteractionSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  });
}

function parseHandoff(data: unknown): HandoffCard | null {
  return cachedParse(parsedHandoffs, data, () => {
    const parsed = HandoffCardSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  });
}

function parseRoutineRun(data: unknown): RoutineRunCard | null {
  return cachedParse(parsedRoutineRuns, data, () => {
    const parsed = RoutineRunCardSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  });
}

function parseForeignCard(item: Readonly<Record<string, unknown>>): PluginItemCard | null {
  return cachedParse(parsedForeignCards, item, () => foreignPluginCard(item));
}

// genui (paseo-plugin-genui) appends its rendered cards to the timeline as
// plugin items and also leaves raw ```ui/```app fences in assistant text.
// We accept only these two kinds at version 1; the data schemas mirror
// genui's shared/rpc.ts (kept local on purpose: importing shared/rpc would
// pull the whole RPC surface into the client bundle).
const GENUI_BLOCK_KIND = "genui-block";
const GENUI_TEXT_KIND = "genui-text";
const GenUiBlockDataSchema = z.object({
  language: z.enum(["ui", "app"]),
  code: z.string(),
  complete: z.boolean(),
  fenceIndex: z.number(),
  messageId: z.string().optional(),
});
const GenUiTextDataSchema = z.object({
  text: z.string(),
  phase: z.enum(["streaming", "complete"]).optional(),
});

function toTime(timestamp: string): number {
  const value = Date.parse(timestamp);
  return Number.isFinite(value) ? value : 0;
}

function toolStatus(value: unknown): ToolCallStatus {
  return value === "running" || value === "failed" || value === "canceled" ? value : "completed";
}

// ---------------------------------------------------------------- rows

/**
 * One row per visible timeline item. Tool calls hidden by Paseo (plan approval,
 * Claude's task tools) are dropped; task lists become per-change rows.
 */
export function buildRows(entries: readonly StreamEntry[], running: boolean): StreamRow[] {
  const rows: StreamRow[] = [];
  let lastTodo: Extract<StreamRow, { kind: "todo" }> | null = null;
  // Only our validated native records can provide a readable rendering of a
  // card reply. A copied JSON message or a stale/missing card stays plain text.
  const interactions = new Map<string, Interaction>();
  for (const { item } of entries) {
    if (item.type !== "plugin" || item.pluginId !== PLUGIN_ID || item.kind !== INTERACTION_CARD.kind || item.version !== INTERACTION_CARD.version) continue;
    const card = parseInteraction(item.data);
    if (card) interactions.set(`bots-card-${card.id}`, card);
  }

  const appendTodo = (entry: StreamEntry, items: TaskEntry[]) => {
    const timestamp = toTime(entry.timestamp);
    const activities = deriveTaskActivities(lastTodo?.items ?? EMPTY, items);
    if (activities.length === 0) {
      if (lastTodo) {
        lastTodo.items = items;
        lastTodo.timestamp = timestamp;
      }
      return;
    }
    const tail = rows[rows.length - 1];
    if (
      activities.length === 1 &&
      activities[0]!.type === "added" &&
      tail?.kind === "todo" &&
      tail.activity.type === "created" &&
      items.every((task) => taskStatus(task) === "pending")
    ) {
      tail.items = items;
      tail.activity = { type: "created", count: items.length };
      tail.timestamp = timestamp;
      lastTodo = tail;
      return;
    }
    activities.forEach((activity, index) => {
      const row: Extract<StreamRow, { kind: "todo" }> = { key: `${entry.seqStart}:todo:${index}`, kind: "todo", turnId: entry.turnId, timestamp, items, activity };
      rows.push(row);
      lastTodo = row;
    });
  };

  entries.forEach((entry, index) => {
    const item = entry.item;
    const base = { key: `e${entry.seqStart}`, turnId: entry.turnId, timestamp: toTime(entry.timestamp) };
    const isLast = index === entries.length - 1;
    switch (item.type) {
      case "user_message": {
        const text = String(item.text ?? "");
        const messageIds = [item.messageId, item.clientMessageId].filter((id): id is string => typeof id === "string");
        const card = messageIds[0] ? interactions.get(messageIds[0]) : undefined;
        const cardReply = card ? interactionReplySummary(card, text, messageIds) : null;
        rows.push({
          ...base,
          kind: "user",
          text,
          ...(cardReply === null ? {} : { cardReply }),
          ...(typeof item.messageId === "string" ? { messageId: item.messageId } : {}),
          ...(typeof item.clientMessageId === "string" ? { clientMessageId: item.clientMessageId } : {}),
        });
        break;
      }
      case "assistant_message": {
        const text = String(item.text ?? "");
        const phase: "streaming" | "complete" = running && isLast ? "streaming" : "complete";
        const segments = segmentMessage(text, phase);
        if (segments.length === 1 && segments[0]!.kind === "text") {
          // No ui/app fence: exactly the historical behavior, including the key.
          rows.push({ ...base, kind: "assistant", text, phase });
          break;
        }
        // The daemon applies no plugin transformer to plugin-client fetches, so
        // split raw ```ui/```app fences ourselves with genui's pure splitter.
        segments.forEach((segment, index) => {
          if (segment.kind === "fence") {
            rows.push({ ...base, key: `${base.key}:genui:${segment.fenceIndex}`, kind: "genui", language: segment.language, code: segment.code, complete: segment.complete, fenceIndex: segment.fenceIndex });
            return;
          }
          // Keep the leading prose segment on the plain entry key so adding a
          // ui/app fence mid-stream does not remount the already-shown text row.
          const key = index === 0 ? base.key : `${base.key}:text:${index}`;
          // The streaming phase applies to the last emitted row of the entry
          // only if it is prose; blocks carry their own `complete` flag.
          rows.push({ ...base, key, kind: "assistant", text: segment.text, phase: phase === "streaming" && index === segments.length - 1 ? "streaming" : "complete" });
        });
        break;
      }
      case "reasoning": {
        const text = String(item.text ?? "");
        rows.push({ ...base, kind: "thought", text, loading: running && isLast });
        break;
      }
      case "tool_call": {
        const name = String(item.name ?? "");
        const status = toolStatus(item.status);
        // A rebuilt provider session can lose plugin rows. Keep the tool result
        // visible until its durable card has been restored.
        const cardId = interactionIdOf({ name, status, detail: item.detail, error: item.error });
        if (cardId && interactions.has(`bots-card-${cardId}`)) break;
        const detail = (item.detail ?? { type: "unknown", input: null, output: null }) as ToolCallDetail;
        if (isHiddenToolCall(name, status) || isHiddenTaskTool(name, entry.provider)) break;
        const tasks = extractTaskEntriesFromToolCall(name, detail.type === "unknown" ? detail.input : null);
        if (tasks) {
          appendTodo(entry, tasks);
          break;
        }
        const key = typeof item.callId === "string" && item.callId ? `tool:${item.callId}` : base.key;
        if (name === "speak" && detail.type === "unknown" && typeof detail.input === "string" && detail.input.trim()) {
          rows.push({ ...base, key, kind: "speak", text: detail.input });
          break;
        }
        rows.push({
          ...base,
          key,
          kind: "tool",
          name,
          status,
          error: item.error ?? null,
          detail,
          ...(item.metadata && typeof item.metadata === "object" ? { metadata: item.metadata as Record<string, unknown> } : {}),
        });
        break;
      }
      case "todo": {
        const items = Array.isArray(item.items) ? (item.items as TaskEntry[]) : [];
        appendTodo(entry, items);
        break;
      }
      case "error":
        rows.push({ ...base, kind: "notification", level: "error", message: String(item.message ?? "") });
        break;
      case "notification": {
        const level = item.level === "warning" || item.level === "error" ? item.level : "info";
        rows.push({ ...base, kind: "notification", level, message: String(item.message ?? "") });
        break;
      }
      case "compaction":
        rows.push({
          ...base,
          kind: "compaction",
          status: item.status === "loading" ? "loading" : "completed",
          ...(item.trigger === "auto" || item.trigger === "manual" ? { trigger: item.trigger } : {}),
          ...(typeof item.preTokens === "number" ? { preTokens: item.preTokens } : {}),
        });
        break;
      case "plugin": {
        // genui's render_ui appends its own items; accept only the two known
        // kinds at version 1. Other plugins' items become read-only cards below.
        if (item.pluginId === "genui") {
          if (item.kind === GENUI_BLOCK_KIND && item.version === 1) {
            const data = GenUiBlockDataSchema.safeParse(item.data);
            if (data.success) {
              rows.push({
                ...base,
                key: `${base.key}:genui:${data.data.fenceIndex}`,
                kind: "genui",
                language: data.data.language,
                code: data.data.code,
                complete: data.data.complete,
                fenceIndex: data.data.fenceIndex,
                ...(data.data.messageId ? { messageId: data.data.messageId } : {}),
              });
            }
            break;
          }
          if (item.kind === GENUI_TEXT_KIND && item.version === 1) {
            const data = GenUiTextDataSchema.safeParse(item.data);
            // Prose segments become ordinary assistant rows so they keep
            // markdown rendering, footers and copy behavior.
            if (data.success) rows.push({ ...base, kind: "assistant", text: data.data.text, phase: data.data.phase ?? (running && isLast ? "streaming" : "complete") });
            break;
          }
          break;
        }
        if (item.pluginId !== PLUGIN_ID) {
          // Another plugin's card (Follow-up's "Needs you"): Paseo draws it with that plugin's
          // renderer, which Bots can't reach, so show what it says instead of dropping it (#38).
          const card = parseForeignCard(item);
          if (!card) break;
          const key = `plugin:${card.pluginId}:${typeof item.id === "string" && item.id ? item.id : base.key}`;
          // A plugin re-appends an item with the same id to update it; the newest copy wins, in place.
          const earlier = rows.findIndex((row) => row.kind === "plugin-item" && row.key === key);
          const row: StreamRow = { ...base, key, kind: "plugin-item", card };
          if (earlier >= 0) rows[earlier] = { ...row, timestamp: rows[earlier]!.timestamp };
          else rows.push(row);
          break;
        }
        if (item.kind === HANDOFF_CARD.kind) {
          if (item.version !== HANDOFF_CARD.version) break;
          const card = parseHandoff(item.data);
          if (card) rows.push({ ...base, key: `handoff:${card.targetAgentId}`, kind: "handoff", card });
          break;
        }
        if (item.kind === INTERACTION_CARD.kind) {
          if (item.version !== INTERACTION_CARD.version) break;
          const card = parseInteraction(item.data);
          if (card) rows.push({ ...base, key: `interaction:${card.id}`, kind: "interaction", card });
          break;
        }
        if (item.kind !== ROUTINE_RUN_CARD.kind) break;
        const card = parseRoutineRun(item.data);
        if (card) rows.push({ ...base, key: `plugin:${String(item.id ?? entry.seqStart)}`, kind: "routine-run", card });
        break;
      }
      default:
        break;
    }
  });
  // FlatList keys must be unique even if a provider reuses a call id.
  const seen = new Set<string>();
  for (const row of rows) {
    let key = row.key;
    for (let n = 1; seen.has(key); n++) key = `${row.key}#${n}`;
    row.key = key;
    seen.add(key);
  }
  return rows;
}

export type AgentStepsLevel = "simple" | "standard" | "detailed";
export const DEFAULT_AGENT_STEPS_LEVEL: AgentStepsLevel = "standard";

export function parseAgentStepsLevel(raw: string | null | undefined): AgentStepsLevel {
  return raw === "simple" || raw === "standard" || raw === "detailed" ? raw : DEFAULT_AGENT_STEPS_LEVEL;
}

function isBackgroundToolRow(row: StreamRow): row is ToolStreamRow {
  return (
    row.kind === "tool" &&
    !row.error &&
    row.detail.type !== "plan" &&
    !proposalIdOf(row) &&
    !appSignIns(row).length &&
    !interactionIdOf(row) &&
    !extractToolSources(row.detail, row.name).length
  );
}

/** Fold only successful, consecutive background steps. Requests, sources and errors stay visible. */
export function groupToolRows(rows: readonly StreamRow[]): StreamRow[] {
  const grouped: StreamRow[] = [];
  let pending: ToolStreamRow[] = [];
  const flush = () => {
    if (pending.length >= 3) grouped.push({ key: `steps:${pending[0]!.key}`, turnId: pending[0]!.turnId, timestamp: pending[pending.length - 1]!.timestamp, kind: "tool-group", tools: pending });
    else grouped.push(...pending);
    pending = [];
  };
  for (const row of rows) {
    if (!isBackgroundToolRow(row) || row.status !== "completed") { flush(); grouped.push(row); continue; }
    if (pending.length && pending[0]!.turnId !== row.turnId) flush();
    pending.push(row);
  }
  flush();
  return grouped;
}

/**
 * Shapes built rows according to the user's Agent steps verbosity:
 * - `detailed`: every thought, task change, and tool call stays individual
 * - `standard`: consecutive completed background tool calls fold into `tool-group` (default)
 * - `simple`: hides thoughts, task updates, and running/completed non-actionable background tools
 *   (relying on `WorkingIndicator` for active turn status) while preserving failed tools,
 *   plan approvals, proposals, app sign-ins, un-restored card fallbacks, sources, and replies.
 */
export function applyAgentStepsLevel(
  rows: readonly StreamRow[],
  level: AgentStepsLevel = DEFAULT_AGENT_STEPS_LEVEL,
): StreamRow[] {
  if (level === "detailed") return [...rows];
  if (level === "standard") return groupToolRows(rows);
  return rows.filter(
    (row) =>
      row.kind !== "thought" &&
      row.kind !== "todo" &&
      !(isBackgroundToolRow(row) && (row.status === "completed" || row.status === "running")),
  );
}

// ---------------------------------------------------------------- turns

type Category = "user" | "assistant" | "tool" | "other";

function category(row: StreamRow | null | undefined): Category | null {
  if (!row) return null;
  switch (row.kind) {
    case "user":
      return "user";
    case "assistant":
      return "assistant";
    case "tool":
    case "tool-group":
    case "thought":
    case "todo":
    case "speak":
      return "tool";
    case "genui":
      // A genui block is assistant content for spacing and turn timing: it
      // belongs to the response turn. It never becomes a footer key —
      // footers copy assistant prose only (latestAssistantInResponse walks
      // back to an assistant row) — so genui rows must not join `assistants`
      // in deriveTurnTiming either.
      return "assistant";
    default:
      return "other";
  }
}

/** turn-membership.ts continuesTurn: canonical turn ids first, else a user message starts a turn. */
/** Routine result cards arrive between turns and belong to none. */
const standsAlone = (row: StreamRow) => row.kind === "routine-run" || row.kind === "interaction" || row.kind === "handoff" || row.kind === "plugin-item";

function continuesTurn(previous: StreamRow | null, next: StreamRow | null): boolean {
  if (!previous || !next || standsAlone(previous) || standsAlone(next)) return false;
  if (previous.turnId !== undefined && next.turnId !== undefined) return previous.turnId === next.turnId;
  return next.kind !== "user";
}

function continuesResponse(previous: StreamRow | null, next: StreamRow | null): boolean {
  if (!previous || !next || standsAlone(previous) || standsAlone(next)) return false;
  return continuesTurn(previous, next) || next.kind !== "user";
}

function isResponseBoundary(previous: StreamRow | null, next: StreamRow | null): boolean {
  return previous !== null && next !== null && !continuesResponse(previous, next);
}

/** spacing.ts getGapBetweenStreamItems. */
export function gapBetween(row: StreamRow | null, below: StreamRow | null): number {
  const a = category(row);
  const b = category(below);
  if (!a || !b) return 0;
  if (a === "user" && b === "user") return 4;
  if (a === "user" && b === "assistant") return 0;
  if (a === "tool" && b === "tool") return 0;
  if (a === "user" && b === "tool") return 16;
  if (a === "assistant" && b === "tool") return 4;
  if (a === "tool" && b === "assistant") return 4;
  return 16;
}

interface TurnTiming {
  completedAt: number;
  durationMs: number | null;
}

/** timeline/turn-time.ts deriveStreamTurnTiming, keyed by assistant row key. */
export function deriveTurnTiming(rows: readonly StreamRow[], running: boolean): Map<string, TurnTiming> {
  const timing = new Map<string, TurnTiming>();
  let userAt: number | null = null;
  let lastAt: number | null = null;
  let assistants: string[] = [];
  let previous: StreamRow | null = null;
  const flush = () => {
    if (lastAt === null || assistants.length === 0) return;
    const value = { completedAt: lastAt, durationMs: userAt !== null ? Math.max(0, lastAt - userAt) : null };
    for (const key of assistants) timing.set(key, value);
  };
  for (const row of rows) {
    if (previous === null || !continuesTurn(previous, row)) {
      flush();
      userAt = row.kind === "user" ? row.timestamp : null;
      lastAt = null;
      assistants = [];
    }
    lastAt = row.timestamp;
    if (row.kind === "assistant") assistants.push(row.key);
    previous = row;
  }
  if (!running) flush();
  return timing;
}

/** The newest assistant row of the response that ends at `index`, walking back to its prompt. */
function latestAssistantInResponse(rows: readonly StreamRow[], index: number): number | null {
  let later: StreamRow | null = null;
  for (let i = index; i >= 0; i--) {
    const row = rows[i]!;
    if (later && !continuesResponse(row, later)) return null;
    if (row.kind === "assistant") return i;
    later = row;
  }
  return null;
}

/** strategy.ts collectAssistantResponseContent. */
function responseText(rows: readonly StreamRow[], index: number): string {
  const messages: string[] = [];
  let later: StreamRow | null = null;
  for (let i = index; i >= 0; i--) {
    const row = rows[i]!;
    if (later && !continuesResponse(row, later)) break;
    if (row.kind === "assistant") messages.push(row.text);
    later = row;
  }
  return messages.reverse().join("\n\n");
}

function footerFor(rows: readonly StreamRow[], assistantIndex: number, timing: Map<string, TurnTiming>): TurnFooterInfo {
  const row = rows[assistantIndex]!;
  const time = timing.get(row.key);
  return { key: row.key, copy: responseText(rows, assistantIndex), completedAt: time?.completedAt ?? null, durationMs: time?.durationMs ?? null };
}

/** layout.ts layoutStream for a forward (oldest-first) list. */
export function layoutStream(rows: readonly StreamRow[], running: boolean): StreamLayout {
  const timing = deriveTurnTiming(rows, running);
  let auxiliaryFooter: TurnFooterInfo | null = null;
  if (!running && rows.length > 0) {
    const assistant = latestAssistantInResponse(rows, rows.length - 1);
    if (assistant !== null) auxiliaryFooter = footerFor(rows, assistant, timing);
  }
  const hasAuxiliaryFooter = running || auxiliaryFooter !== null;
  const items = rows.map((row, index): StreamLayoutItem => {
    const below = rows[index + 1] ?? null;
    let footer: TurnFooterInfo | null = null;
    if (row.kind !== "user" && isResponseBoundary(row, below)) {
      const assistant = latestAssistantInResponse(rows, index);
      if (assistant !== null && rows[assistant]!.key !== auxiliaryFooter?.key) footer = footerFor(rows, assistant, timing);
    }
    const compactBottom = row.kind === "assistant" && (footer !== null || (hasAuxiliaryFooter && below === null));
    return { row, gapBelow: footer ? 0 : gapBetween(row, below), compactBottom, footer };
  });
  return { items, auxiliaryFooter };
}

// ---------------------------------------------------------------- identity

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return false;
}

function shallowEqual(a: object, b: object): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => sameValue(left[key], right[key]));
}

function sameFooter(a: TurnFooterInfo | null, b: TurnFooterInfo | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.key === b.key && a.copy === b.copy && a.completedAt === b.completedAt && a.durationMs === b.durationMs;
}

/**
 * Keeps the previous object for every row and layout item whose content didn't
 * change, so memoised rows skip rendering while another row streams.
 */
export function retainLayout(previous: StreamLayout | null, next: StreamLayout): StreamLayout {
  if (!previous) return next;
  const byKey = new Map(previous.items.map((item) => [item.row.key, item]));
  let changed = previous.items.length !== next.items.length;
  const items = next.items.map((item, index) => {
    const old = byKey.get(item.row.key);
    if (!old) {
      changed = true;
      return item;
    }
    const row = old.row === item.row || (old.row.kind === item.row.kind && shallowEqual(old.row, item.row)) ? old.row : item.row;
    const same = row === old.row && old.gapBelow === item.gapBelow && old.compactBottom === item.compactBottom && sameFooter(old.footer, item.footer);
    const kept = same ? old : { ...item, row };
    if (kept !== previous.items[index]) changed = true;
    return kept;
  });
  const auxiliaryFooter = sameFooter(previous.auxiliaryFooter, next.auxiliaryFooter) ? previous.auxiliaryFooter : next.auxiliaryFooter;
  if (!changed && auxiliaryFooter === previous.auxiliaryFooter) return previous;
  return { items: changed ? items : previous.items, auxiliaryFooter };
}

/** Keep inputs focused while reading on Android and during programmatic web scrolling. */
export function chatKeyboardDismissMode(platform: "ios" | "android" | "web"): "none" | "interactive" {
  return platform === "ios" ? "interactive" : "none";
}

// ---------------------------------------------------------------- timeline merge

export interface MergeableEntry {
  seqStart: number;
  seqEnd: number;
  sourceSeqRanges?: readonly { startSeq: number; endSeq: number }[];
  item?: unknown;
}

function sameEntry(a: MergeableEntry, b: MergeableEntry): boolean {
  if (a.seqStart !== b.seqStart || a.seqEnd !== b.seqEnd) return false;
  if (JSON.stringify(a.sourceSeqRanges ?? null) !== JSON.stringify(b.sourceSeqRanges ?? null)) return false;
  if (a.item === b.item) return true;
  try {
    return JSON.stringify(a.item ?? null) === JSON.stringify(b.item ?? null);
  } catch {
    return false;
  }
}

/**
 * Merges a fetched page into the entries we hold, by the projected entry's
 * first seq: a re-sent entry (a message still streaming, a tool that finished)
 * replaces the old one, unchanged ones keep their identity.
 */
/** Rows whose text contains `needle` (lower-case), by index: what the user and the bot wrote. */
export function findRows(items: readonly StreamLayoutItem[], needle: string): number[] {
  if (!needle) return [];
  return items.flatMap((item, index) => {
    const row = item.row;
    const text = row.kind === "user" ? `${row.text}\n${row.cardReply ?? ""}` : row.kind === "assistant" || row.kind === "speak" ? row.text : row.kind === "genui" ? row.code : row.kind === "interaction" ? interactionSearchText(row.card) : row.kind === "handoff" ? handoffSearchText(row.card) : row.kind === "plugin-item" ? pluginItemSearchText(row.card) : "";
    return text.toLowerCase().includes(needle) ? [index] : [];
  });
}

export function mergeEntries<T extends MergeableEntry>(current: readonly T[], incoming: readonly T[]): T[] {
  if (incoming.length === 0) return current as T[];
  const bySeq = new Map<number, T>();
  for (const entry of current) bySeq.set(entry.seqStart, entry);
  let changed = false;
  for (const entry of incoming) {
    const existing = bySeq.get(entry.seqStart);
    if (existing && sameEntry(existing, entry)) continue;
    bySeq.set(entry.seqStart, entry);
    changed = true;
  }
  if (!changed) return current as T[];
  return [...bySeq.values()].sort((a, b) => a.seqStart - b.seqStart);
}
