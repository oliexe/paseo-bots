// Pure composer logic, mirroring Paseo's composer (packages/app/src/composer). No React
// Native imports here so it can be unit tested.
import type { ComposerAttachment } from "../../../shared/attachments";

// ---------------------------------------------------------------- send behaviour

/** The action for messages sent while a bot is working. Default "steer". */
export type SendBehavior = "interrupt" | "steer" | "queue";
export const DEFAULT_SEND_BEHAVIOR: SendBehavior = "steer";

/** Parses a saved send preference, falling back to "steer". */
export function parseSendBehavior(raw: string | null | undefined): SendBehavior {
  if (!raw) return DEFAULT_SEND_BEHAVIOR;
  try {
    const value = (JSON.parse(raw) as { sendBehavior?: unknown } | null)?.sendBehavior;
    return value === "interrupt" || value === "steer" || value === "queue" ? value : DEFAULT_SEND_BEHAVIOR;
  } catch {
    return DEFAULT_SEND_BEHAVIOR;
  }
}

/**
 * The keys that send a message: Enter alone, or Cmd/Ctrl+Enter while Enter inserts a newline.
 * Mirrors Paseo's Settings → "Send shortcut" (sendShortcut in the host app settings).
 */
export type SendShortcut = "enter" | "mod-enter";
export const DEFAULT_SEND_SHORTCUT: SendShortcut = "enter";

/** Parses a saved send shortcut, falling back to "enter". */
export function parseSendShortcut(raw: string | null | undefined): SendShortcut {
  if (!raw) return DEFAULT_SEND_SHORTCUT;
  try {
    const value = (JSON.parse(raw) as { sendShortcut?: unknown } | null)?.sendShortcut;
    return value === "mod-enter" ? "mod-enter" : DEFAULT_SEND_SHORTCUT;
  } catch {
    return DEFAULT_SEND_SHORTCUT;
  }
}

/** Queueing behind a permission prompt would strand the message, so Paseo interrupts instead (input/state.ts). */
export function resolveActiveSendBehavior(behavior: SendBehavior, hasPendingPermission: boolean): SendBehavior {
  return behavior === "queue" && hasPendingPermission ? "interrupt" : behavior;
}

/** What the daemon does with a message that arrives mid-turn (composer/index.tsx submitMessage). */
export function activeTurnBehaviorFor(behavior: SendBehavior): "steer" | "interrupt" {
  return behavior === "steer" ? "steer" : "interrupt";
}

export type SendAction = "send" | "queue" | "none";

/** Enter / the send button (input/state.ts runDefaultSendAction). */
export function resolveDefaultAction(input: { behavior: SendBehavior; running: boolean; canQueue: boolean }): SendAction {
  return input.behavior === "queue" && input.running && input.canQueue ? "queue" : "send";
}

/** Cmd/Ctrl+Enter (input/state.ts runAlternateSendAction). */
export function resolveAlternateAction(input: { behavior: SendBehavior; running: boolean; canQueue: boolean }): SendAction {
  if (input.behavior === "queue") return "send";
  return input.running && input.canQueue ? "queue" : "none";
}

export type PrimaryActionKind = "send" | "active" | "none";

/** Which button sits at the right of the toolbar (input.tsx resolvePrimaryActionKind). */
export function resolvePrimaryAction(input: { hasContent: boolean; running: boolean; loading: boolean }): PrimaryActionKind {
  if (input.hasContent) return "send";
  if (input.running) return "active";
  if (input.loading) return "send";
  return "none";
}

/** input/labels.ts resolveSubmitAccessibilityLabel with Paseo's English strings. */
export function submitAccessibilityLabel(input: { canPressLoading: boolean; behavior: SendBehavior; running: boolean }): string {
  if (input.canPressLoading) return "Interrupt agent";
  if (input.behavior === "queue" && input.running) return "Queue message";
  if (input.running) return input.behavior === "steer" ? "Send and steer" : "Send and interrupt";
  return "Send message";
}

// ---------------------------------------------------------------- keys

export interface ComposerKeyEvent {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/** utils/keyboard-ime.ts: Enter while an IME is composing confirms the candidate, it doesn't send. */
export function isImeComposing(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return Boolean(event.isComposing) || event.keyCode === 229;
}

/**
 * input.tsx handleDesktopKeyPressImpl: Enter sends only on desktop web, Shift+Enter is a
 * newline, Cmd/Ctrl+Enter is the alternate action while the agent runs. With Paseo's
 * "Send shortcut" set to Cmd/Ctrl+Enter, plain Enter inserts a newline instead of sending.
 */
export function resolveEnterKey(
  event: ComposerKeyEvent,
  context: { submitOnEnter: boolean; running: boolean; canQueue: boolean; sendShortcut?: SendShortcut },
): "default" | "alternate" | null {
  if (isImeComposing(event)) return null;
  if (event.key !== "Enter" || !context.submitOnEnter || event.shiftKey) return null;
  const modified = Boolean(event.metaKey || event.ctrlKey);
  // Enter inserts a newline; Cmd/Ctrl+Enter is the one send key and always takes the
  // default action, like Paseo's resolveMessageInputEnterAction.
  if ((context.sendShortcut ?? DEFAULT_SEND_SHORTCUT) === "mod-enter") return modified ? "default" : null;
  if (modified && context.running && context.canQueue) return "alternate";
  return "default";
}

// ---------------------------------------------------------------- input height

export const MIN_INPUT_HEIGHT_WEB = 46;
export const MIN_INPUT_HEIGHT_NATIVE = 30;
const DEFAULT_MAX_INPUT_HEIGHT = 160;

/** A wide foldable still loses vertical space to its software keyboard. */
export function resolveComposerPadding(layout: { compact: boolean; platform: string }, keyboardOpen: boolean) {
  const mobileKeyboard = layout.platform !== "web" && keyboardOpen;
  return { vertical: layout.compact || mobileKeyboard ? 8 : 16, bottom: mobileKeyboard ? 8 : 16 };
}

/** input.tsx resolveMaxInputHeight: at least 160, otherwise half the window. */
export function resolveMaxInputHeight(windowHeight: number): number {
  if (!Number.isFinite(windowHeight) || windowHeight <= 0) return DEFAULT_MAX_INPUT_HEIGHT;
  return Math.max(DEFAULT_MAX_INPUT_HEIGHT, Math.floor(windowHeight * 0.5));
}

export function clampHeight(height: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, height));
}

// ---------------------------------------------------------------- queue

export interface QueuedMessage {
  id: string;
  text: string;
  attachments: ComposerAttachment[];
}

export function enqueue(queue: readonly QueuedMessage[], message: QueuedMessage): QueuedMessage[] {
  if (!message.text.trim() && message.attachments.length === 0) return [...queue];
  return [...queue, message];
}

/** Takes one message out of the queue (edit, send now, drain). */
export function takeQueued(queue: readonly QueuedMessage[], id: string): { item: QueuedMessage | null; rest: QueuedMessage[] } {
  const item = queue.find((entry) => entry.id === id) ?? null;
  return { item, rest: item ? queue.filter((entry) => entry.id !== id) : [...queue] };
}

/** Whether the next queued message should go out now: the agent is idle and nothing is in flight. */
export function shouldDrainQueue(input: { running: boolean; queued: number; inFlight: boolean; hasAgent: boolean }): boolean {
  return input.hasAgent && !input.running && input.queued > 0 && !input.inFlight;
}

export type QueueDrainState = "idle" | "sending" | "awaiting" | "paused" | "stopped";

/** A user stop stays paused even while the daemon still reports the interrupted turn running. */
export function queueDrainAfterRunning(state: QueueDrainState, running: boolean): QueueDrainState {
  return running && (state === "awaiting" || state === "paused") ? "idle" : state;
}

// ---------------------------------------------------------------- drafts

export interface ComposerDraft {
  text: string;
  attachments: ComposerAttachment[];
  updatedAt: number;
}

/** One draft per chat, like Paseo's `agent:<serverId>:<agentId>` draft keys; new chats share a per-bot draft. */
export function composerDraftKey(hostKey: string, botId: string, agentId: string | null, forkId?: string): string {
  if (!agentId && forkId) return "fork:" + hostKey + ":" + botId + ":" + forkId;
  return agentId ? `agent:${hostKey}:${agentId}` : `new:${hostKey}:${botId}`;
}

/** Keep the user's unfinished reply when a reviewed card adds its text to the composer. */
export function appendDraftText(current: string, addition: string): string {
  if (!addition.trim()) return current;
  return current.trim() ? `${current.replace(/\s+$/, "")}\n\n${addition}` : addition;
}

export function isDraftEmpty(draft: { text: string; attachments: readonly unknown[] } | null | undefined): boolean {
  return !draft || (draft.text.length === 0 && draft.attachments.length === 0);
}

const MAX_DRAFTS = 50;
const MAX_DRAFT_BYTES = 2 * 1024 * 1024;

function isAttachment(value: unknown): value is ComposerAttachment {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== "string" || typeof entry.name !== "string" || typeof entry.size !== "number") return false;
  if (entry.kind === "image") return typeof entry.data === "string" && typeof entry.mimeType === "string";
  if (entry.kind === "text") return typeof entry.text === "string";
  if (entry.kind === "file") return typeof entry.path === "string" && typeof entry.mimeType === "string";
  return false;
}

export function parseDrafts(raw: string | null | undefined): Record<string, ComposerDraft> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const drafts: Record<string, ComposerDraft> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const entry = value as Record<string, unknown>;
      const text = typeof entry.text === "string" ? entry.text : "";
      const attachments = Array.isArray(entry.attachments) ? entry.attachments.filter(isAttachment) : [];
      const updatedAt = typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0;
      if (!isDraftEmpty({ text, attachments })) drafts[key] = { text, attachments, updatedAt };
    }
    return drafts;
  } catch {
    return {};
  }
}

/**
 * Keeps the newest drafts and, when the store would outgrow storage quotas, drops image
 * data from the oldest drafts first. If text alone is too large, keep the newest
 * drafts; a single oversized draft retains the prefix that fits the budget.
 */
export function serializeDrafts(drafts: Record<string, ComposerDraft>, limits: { maxDrafts?: number; maxBytes?: number } = {}): string {
  const maxDrafts = Math.max(0, Math.floor(limits.maxDrafts ?? MAX_DRAFTS));
  const maxBytes = Math.max(2, Math.floor(limits.maxBytes ?? MAX_DRAFT_BYTES));
  const entries = Object.entries(drafts)
    .filter(([, draft]) => !isDraftEmpty(draft))
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, maxDrafts);
  let json = JSON.stringify(Object.fromEntries(entries));
  for (let index = entries.length - 1; index >= 0 && utf8Length(json) > maxBytes; index--) {
    const [key, draft] = entries[index]!;
    if (!draft.attachments.some((attachment) => attachment.kind === "image")) continue;
    entries[index] = [key, { ...draft, attachments: draft.attachments.filter((attachment) => attachment.kind !== "image") }];
    json = JSON.stringify(Object.fromEntries(entries.filter(([, value]) => !isDraftEmpty(value))));
  }
  while (entries.length > 1 && utf8Length(json) > maxBytes) {
    entries.pop();
    json = JSON.stringify(Object.fromEntries(entries.filter(([, value]) => !isDraftEmpty(value))));
  }
  if (entries.length === 1 && utf8Length(json) > maxBytes) {
    const [key, draft] = entries[0]!;
    let low = 0, high = draft.text.length;
    const encode = (length: number) => JSON.stringify({ [key]: { ...draft, text: draft.text.slice(0, length), attachments: [] } });
    if (utf8Length(encode(0)) > maxBytes) return "{}";
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (utf8Length(encode(mid)) <= maxBytes) low = mid;
      else high = mid - 1;
    }
    json = encode(low);
  }
  return json;
}

/** UTF-8 byte count without depending on Buffer or a native TextEncoder. */
function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) { const point = char.codePointAt(0)!; bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4; }
  return bytes;
}

/**
 * A failed send puts its text and attachments back (composer/submit.ts). Anything typed
 * while it was in flight is kept after it instead of being overwritten.
 */
export function restoreFailedSend(
  failed: { text: string; attachments: ComposerAttachment[] },
  current: { text: string; attachments: ComposerAttachment[] },
): { text: string; attachments: ComposerAttachment[] } {
  const typed = current.text.trim();
  const text = !typed ? failed.text : !failed.text ? current.text : `${failed.text}\n${current.text}`;
  const ids = new Set(failed.attachments.map((attachment) => attachment.id));
  return { text, attachments: [...failed.attachments, ...current.attachments.filter((attachment) => !ids.has(attachment.id))] };
}

// ---------------------------------------------------------------- context window meter

export interface ContextUsage {
  percent: number;
  used: number;
  max: number;
  costUsd: number | null;
}

/** components/context-window-meter.tsx: only valid numbers produce a reading. */
export function contextUsage(
  usage: { contextWindowMaxTokens?: number | null; contextWindowUsedTokens?: number | null; totalCostUsd?: number | null } | null | undefined,
): ContextUsage | null {
  const max = usage?.contextWindowMaxTokens;
  const used = usage?.contextWindowUsedTokens;
  if (typeof max !== "number" || typeof used !== "number" || !Number.isFinite(max) || max <= 0 || !Number.isFinite(used) || used < 0) return null;
  const cost = usage?.totalCostUsd;
  return { percent: (used / max) * 100, used, max, costUsd: typeof cost === "number" ? cost : null };
}

/** Paseo's meter colours: destructive above 90%, amber from 70%, muted otherwise. */
export function meterTone(percent: number): "danger" | "warning" | "normal" {
  const clamped = Math.max(0, Math.min(100, percent));
  if (clamped > 90) return "danger";
  if (clamped >= 70) return "warning";
  return "normal";
}

/** context-window-meter.utils.ts formatTokenCount. */
export function formatTokenCount(value: number): string {
  if (value >= 1_000_000) return `${Math.round(value / 1_000_000)}m`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return Math.round(value).toString();
}

export function formatSessionCost(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  return value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
}

/**
 * The ring is drawn from two half-rings clipped to the right and left halves (no SVG in
 * plugins). Each half-ring is a circle with its top and right borders coloured; these are
 * the rotations, in degrees, that sweep `percent` clockwise from 12 o'clock.
 */
export function ringRotations(percent: number): { right: number; left: number | null } {
  const p = Math.max(0, Math.min(100, percent)) / 100;
  return { right: 225 + 360 * Math.min(p, 0.5), left: p > 0.5 ? 360 * p - 135 : null };
}

// ---------------------------------------------------------------- slash commands

export type ClientSlashCommandKind = "archive-agent" | "replace-agent-with-draft";

export interface SlashCommand {
  name: string;
  description: string;
  argumentHint: string;
  kind?: "command" | "skill";
  aliases?: readonly string[];
  clientKind?: ClientSlashCommandKind;
  execution?: "immediate";
}

export interface ClientSlashCommand extends SlashCommand {
  readonly aliases: readonly string[];
  readonly clientKind: ClientSlashCommandKind;
  readonly execution: "immediate";
}

/** Paseo's built-in client slash commands, mirrored because the plugin SDK doesn't expose them. */
export const CLIENT_SLASH_COMMANDS: readonly ClientSlashCommand[] = [
  { name: "exit", aliases: ["quit", "q"], description: "Archive the current chat", argumentHint: "", kind: "command", clientKind: "archive-agent", execution: "immediate" },
  { name: "clear", aliases: ["new"], description: "Archive this chat and start a new chat", argumentHint: "", kind: "command", clientKind: "replace-agent-with-draft", execution: "immediate" },
];

const CLIENT_SLASH_COMMAND_BY_NAME = new Map<string, ClientSlashCommand>();
for (const command of CLIENT_SLASH_COMMANDS) {
  CLIENT_SLASH_COMMAND_BY_NAME.set(command.name.toLowerCase(), command);
  for (const alias of command.aliases) CLIENT_SLASH_COMMAND_BY_NAME.set(alias.toLowerCase(), command);
}

/** Matches an exact Paseo client slash command (e.g. /clear, /new, /exit) when no files are attached. */
export function resolveClientSlashCommand({ text, hasAttachments }: { text: string; hasAttachments: boolean }): ClientSlashCommand | null {
  if (hasAttachments) return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;
  const name = trimmed.slice(1).toLowerCase();
  if (!name || /\s/.test(name)) return null;
  return CLIENT_SLASH_COMMAND_BY_NAME.get(name) ?? null;
}

/** The `/word` being typed before the cursor: `start` at the draft's beginning, `inline` after whitespace elsewhere. */
export interface SlashCommandRange {
  start: number;
  end: number;
  query: string;
  position: "start" | "inline";
}

/** The slash command typed just before the cursor, else null (Paseo's findActiveSlashCommand). */
export function commandQuery(text: string, cursor: number): SlashCommandRange | null {
  const before = text.slice(0, Math.max(0, Math.min(cursor, text.length)));
  // Only the nearest slash can match: any earlier one would have this slash in its query.
  const start = before.lastIndexOf("/");
  if (start < 0 || (start > 0 && !/\s/.test(before[start - 1]!))) return null;
  const query = before.slice(start + 1);
  if (/[\s"']/.test(query)) return null;
  return { start, end: before.length, query, position: start === 0 ? "start" : "inline" };
}

/** Inline slashes only offer provider skills (Paseo's filterInlineSkillCommandEntries); the start also gets local commands. */
export function commandsAt(position: SlashCommandRange["position"], local: readonly SlashCommand[], provider: readonly SlashCommand[]): SlashCommand[] {
  return position === "inline" ? provider.filter((command) => command.kind === "skill") : withPluginCommands(local, provider);
}

/** The plugin's own commands first; a provider command with the same name or alias is hidden (Paseo's mergeSlashCommandSources). */
export function withPluginCommands(plugin: readonly SlashCommand[], provider: readonly SlashCommand[]): SlashCommand[] {
  const taken = new Set<string>();
  for (const command of plugin) {
    taken.add(command.name.toLowerCase());
    for (const alias of command.aliases ?? []) taken.add(alias.toLowerCase());
  }
  return [...plugin, ...provider.filter((command) => !taken.has(command.name.toLowerCase()))];
}

/** Exact matches first, then prefix matches, then substring matches across names and aliases, each alphabetical. */
export function filterCommands(commands: readonly SlashCommand[], query: string, limit = 50): SlashCommand[] {
  const q = query.toLowerCase();
  const exact: SlashCommand[] = [];
  const prefix: SlashCommand[] = [];
  const contains: SlashCommand[] = [];
  for (const command of commands) {
    const terms = [command.name, ...(command.aliases ?? [])].map((term) => term.toLowerCase());
    if (q && terms.includes(q)) exact.push(command);
    else if (terms.some((term) => term.startsWith(q))) prefix.push(command);
    else if (q && terms.some((term) => term.includes(q))) contains.push(command);
  }
  const byName = (a: SlashCommand, b: SlashCommand) => a.name.localeCompare(b.name);
  return [...exact.sort(byName), ...prefix.sort(byName), ...contains.sort(byName)].slice(0, limit);
}

/** Replaces just the typed `/word`, keeping the text around it; a trailing space is added only at the end of the draft. */
export function applyCommand(text: string, range: SlashCommandRange, command: SlashCommand): { text: string; cursor: number } {
  const after = text.slice(range.end);
  const inserted = `/${command.name}${after ? "" : " "}`;
  return { text: text.slice(0, range.start) + inserted + after, cursor: range.start + inserted.length };
}
