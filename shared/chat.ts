import type { WireAttachment } from "./attachments";
import { BOT_LABEL, buildAgentConfig, defaultModelId, type AutoRename, type Bot, type Library, type PluginServers } from "./bot";
import { expandProviderSnapshotEntries, type ProviderSnapshotPayload } from "./provider-snapshot";

/** Label on chats started by a routine, carrying the routine id. */
export const ROUTINE_LABEL = "paseo-bots.routine";
/** Longest title Paseo accepts (protocol/agent-title-limits.ts). */
const MAX_TITLE_CHARS = 200;

/** Older chats were titled "[Bot Name] …"; places grouped by bot show them without the prefix. */
export function displayTitle(title: string | null | undefined): string {
  return (title ?? "").replace(/^\[[^\]]*\]\s*/, "") || "New chat";
}

/** Where a bot's chats live. */
export interface BotPlacement {
  /** The bot's own folder: its workspace's working folder. */
  path: string;
  /** Folder of the shared Bots project, or null when the bot has its own working folder. */
  projectRoot: string | null;
}

const normalize = (path: string | null | undefined) => (path ?? "").replace(/[\\/]+$/, "");

/** Paseo label on delegated subagents (matches @getpaseo/protocol PARENT_AGENT_ID_LABEL). */
export const PARENT_AGENT_LABEL = "paseo.parent-agent-id";

export function isSubagentLabels(labels: Record<string, string> | null | undefined): boolean {
  const parent = labels?.[PARENT_AGENT_LABEL];
  return typeof parent === "string" && parent.trim().length > 0;
}

/** Label on short-lived agents Bots runs for itself (Auto-rename's title agent). They're never chats. */
export const HELPER_LABEL = "paseo-bots.helper";

/** Agents in a bot's workspace that aren't its chats: delegated subagents and Bots' own helpers. */
export function isNotBotChat(labels: Record<string, string> | null | undefined): boolean {
  return isSubagentLabels(labels) || !!labels?.[HELPER_LABEL];
}

export type BotWorkspaceIdentity = Pick<Bot, "id" | "name" | "cwd" | "chatWorkspace">;

/** Workspace metadata key holding the owning bot's id, so a renamed workspace stays the bot's. */
export const BOT_WORKSPACE_METADATA = "paseo-bots.bot";

export interface BotWorkspaceCandidate {
  id?: string;
  background?: boolean;
  projectRootPath?: string | null;
  workspaceDirectory?: string | null;
  title?: string | null;
  metadata?: Record<string, unknown> | null;
}

function workspaceBotId(workspace: Pick<BotWorkspaceCandidate, "metadata">): string | null {
  const value = workspace.metadata?.[BOT_WORKSPACE_METADATA];
  return typeof value === "string" && value ? value : null;
}

/**
 * Whether a Paseo workspace belongs exclusively to this bot:
 * - Managed-folder bot (no custom `cwd`): its workspace directory sits at `<projectRoot>/<bot.id>`
 *   (matches both background and visible workspaces, plus legacy `Bots`/`home` folders).
 * - Custom-folder bot (`bot.cwd` set): matches `bot.cwd`, either a background workspace (owned by
 *   Bots) or a visible workspace when `chatWorkspace === "visible"`, and either the bot's metadata
 *   marker or (for workspaces created before the marker) the bot's title.
 */
export function isBotWorkspace(workspace: BotWorkspaceCandidate, bot: BotWorkspaceIdentity): boolean {
  const dir = normalize(workspace.workspaceDirectory ?? workspace.projectRootPath);
  if (!dir) return false;
  if (bot.cwd) {
    const modeMatches = workspace.background === true || bot.chatWorkspace === "visible";
    const owner = workspaceBotId(workspace);
    return modeMatches && dir === normalize(bot.cwd) && (owner === bot.id || (owner === null && workspace.title === bot.name));
  }
  const owner = workspaceBotId(workspace);
  if (owner && owner !== bot.id) return false;
  const root = normalize(workspace.projectRootPath);
  if (root && root !== dir) {
    return dir === `${root}/${bot.id}` || dir === `${root}\\${bot.id}`;
  }
  const segments = dir.split(/[\\/]/).filter(Boolean);
  const parent = segments[segments.length - 2];
  const tail = segments[segments.length - 1];
  return tail === bot.id && (parent === "Bots" || parent === "home");
}

/** A worktree has its own directory under the project; a main checkout is the project root itself. */
export function isWorktreeWorkspace(workspace: Pick<BotWorkspaceCandidate, "projectRootPath" | "workspaceDirectory">): boolean {
  const dir = normalize(workspace.workspaceDirectory);
  const root = normalize(workspace.projectRootPath);
  return !!dir && !!root && dir !== root;
}

// The part of Paseo's API these helpers use. Shared code may only import the plugin SDK's
// root, so the app and the server pass their Paseo API in, and it's checked against this.

interface ChatWorkspace {
  background?: boolean;
  projectId: string;
  projectRootPath: string;
  workspaceDirectory?: string;
  title?: string | null;
  metadata?: Record<string, unknown> | null;
  archivingAt?: string | null;
}

type ChatMetadataValue = string | number | boolean | null | ChatMetadataValue[] | { [key: string]: ChatMetadataValue };
export type ChatMetadata = Record<string, ChatMetadataValue>;

interface WorkspaceHandle {
  current(): ChatWorkspace | null;
  refresh(): Promise<ChatWorkspace | null>;
  setTitle(title: string): Promise<unknown>;
  setMetadata?(patch: Record<string, string | null>): Promise<unknown>;
  archive(): Promise<unknown>;
  readonly agents: {
    create(options: {
      agentId?: string;
      config: ReturnType<typeof buildAgentConfig>;
      labels: Record<string, string>;
      metadata?: ChatMetadata;
      prompt?: string;
      title?: string;
      /** Paseo background agent: hidden from Paseo lists/tabs and native notifications. */
      background?: boolean;
      images?: { data: string; mimeType: string }[];
      attachments?: WireAttachment[];
      clientMessageId?: string;
    }): Promise<{ readonly id: string }>;
  };
}

export interface ChatApi {
  readonly projects: { list(): Promise<{ projects: ChatWorkspace[] }> };
  readonly workspaces: {
    list(options?: { filter: { includeBackground: boolean } }): Promise<{ entries: ChatWorkspace[] }>;
    ref(workspace: string | ChatWorkspace): WorkspaceHandle;
    open(path: string): Promise<WorkspaceHandle>;
    create(options: { title: string; background: boolean; source: { kind: "directory"; path: string; projectId?: string } }): Promise<WorkspaceHandle>;
  };
  readonly providers: {
    snapshot(): Promise<
      ProviderSnapshotPayload<{ provider: string; models?: { id: string; isDefault?: boolean; isSelectable?: boolean }[] }>
    >;
  };
}

/**
 * The Bots project: one Paseo project for the plugin, one workspace per bot.
 * Paseo registers a project the first time a folder is opened; that opening
 * also creates a workspace for the project folder itself, which is archived so
 * the project only lists bot workspaces.
 */
async function botsProjectId(api: ChatApi, root: string): Promise<string> {
  const { projects } = await api.projects.list();
  const existing = projects.find((project) => normalize(project.projectRootPath) === normalize(root));
  if (existing) return existing.projectId;
  const rootWorkspace = await api.workspaces.open(root);
  const snapshot = rootWorkspace.current() ?? (await rootWorkspace.refresh());
  if (!snapshot) throw new Error("Paseo didn't register the Bots project.");
  await rootWorkspace.archive().catch(() => undefined);
  return snapshot.projectId;
}

/** Marks a workspace as this bot's without touching a title the user may have chosen. */
async function tagBotWorkspace(handle: WorkspaceHandle, botId: string): Promise<void> {
  if (typeof handle.setMetadata !== "function") return;
  try {
    await handle.setMetadata({ [BOT_WORKSPACE_METADATA]: botId });
  } catch {
    // Older hosts lack workspace metadata; the directory/title fallback still finds the workspace.
  }
}

/**
 * The workspace a /clear came from, if it still fits this bot: active, at the bot's current folder
 * and visibility, and not claimed by another bot. Otherwise the caller falls back to the bot lookup,
 * so a folder or visibility change made before /clear still takes effect.
 */
async function pinnedBotWorkspace(api: ChatApi, workspaceId: string, bot: Bot, placement: BotPlacement): Promise<WorkspaceHandle | null> {
  try {
    const handle = api.workspaces.ref(workspaceId);
    const snapshot = handle.current() ?? (await handle.refresh());
    if (!snapshot || snapshot.archivingAt) return null;
    if ((snapshot.background === true) !== (bot.chatWorkspace !== "visible")) return null;
    if (normalize(snapshot.workspaceDirectory ?? snapshot.projectRootPath) !== normalize(placement.path)) return null;
    const owner = workspaceBotId(snapshot);
    if (owner && owner !== bot.id) return null;
    return handle;
  } catch {
    return null;
  }
}

/**
 * Finds the bot's workspace (by its folder) or creates it. A bot keeps one background workspace
 * (only Bots lists it) and, when its chats are set to be visible, one normal workspace that
 * Paseo's sidebar and other dashboards list too. Existing workspaces keep any title the user gave
 * them; the bot id lives in workspace metadata so a rename never makes Bots create a new workspace.
 */
async function ensureBotWorkspace(api: ChatApi, bot: Bot, placement: BotPlacement) {
  const background = bot.chatWorkspace !== "visible";
  const { entries } = await api.workspaces.list({ filter: { includeBackground: true } });
  const candidates = entries.filter(
    (workspace) =>
      (workspace.background === true) === background &&
      normalize(workspace.workspaceDirectory ?? workspace.projectRootPath) === normalize(placement.path),
  );
  const tagged = candidates.find((workspace) => workspaceBotId(workspace) === bot.id);
  const untagged = candidates.filter((workspace) => workspaceBotId(workspace) === null);
  const mine = placement.projectRoot !== null
    ? tagged ?? untagged[0]
    // A custom folder can hold other workspaces (the user's own, other bots' legacy ones), so an
    // untagged workspace is only ours by the legacy title match. A workspace renamed before it was
    // tagged is picked up again through /clear, which pins the chat's own workspace.
    : tagged ?? untagged.find((workspace) => workspace.title === bot.name);
  if (mine) {
    const handle = api.workspaces.ref(mine);
    if (workspaceBotId(mine) !== bot.id) await tagBotWorkspace(handle, bot.id);
    return handle;
  }
  const projectId = placement.projectRoot ? await botsProjectId(api, placement.projectRoot) : undefined;
  const created = await api.workspaces.create({
    title: bot.name,
    background,
    source: { kind: "directory", path: placement.path, ...(projectId ? { projectId } : {}) },
  });
  await tagBotWorkspace(created, bot.id);
  return created;
}

/**
 * Renames the bot's workspace after the bot itself is renamed. Only workspaces still carrying the
 * previous bot name move; a workspace the user renamed keeps its own title.
 */
export async function syncBotWorkspaceTitle(api: ChatApi, bot: Bot, placement: BotPlacement, previousName?: string): Promise<void> {
  if (placement.projectRoot === null) return;
  const { entries } = await api.workspaces.list({ filter: { includeBackground: true } });
  // Both of the bot's workspaces (background and visible) carry its name.
  const mine = entries.filter(
    (workspace) =>
      normalize(workspace.workspaceDirectory ?? workspace.projectRootPath) === normalize(placement.path) &&
      (previousName === undefined || workspace.title === previousName),
  );
  for (const workspace of mine) if (workspace.title !== bot.name) await api.workspaces.ref(workspace).setTitle(bot.name);
}

export interface StartChatInput {
  bot: Bot;
  /** Resolves the bot's MCP servers. */
  library: Library;
  /** The chat's agent id, picked in advance so its tools URL can name it. */
  agentId?: string;
  /** The plugin's servers for this chat (tools, connected apps), from the relay on the bot's host. */
  plugin?: PluginServers;
  placement: BotPlacement;
  /** Keep the chat in this existing workspace (for /clear), falling back to the bot workspace if it is gone. */
  workspaceId?: string;
  /** Omit to create an idle chat without starting a turn. */
  prompt?: string;
  systemPrompt: string;
  /** Provider-specific options chosen on the draft (`config.options`). */
  options?: Record<string, unknown>;
  /** Defaults to Paseo's own title derived from the prompt. */
  title?: string;
  labels?: Record<string, string>;
  metadata?: ChatMetadata;
  images?: { data: string; mimeType: string }[];
  attachments?: WireAttachment[];
  clientMessageId?: string;
}

/** Fingerprint of the bot setup a chat was started with (see `botSetupFingerprint`). */
export const SETUP_LABEL = "paseo-bots.setup";

/**
 * A short fingerprint of the bot settings a chat takes only when it starts: the soul and memory in
 * its system prompt, its skills, MCP servers and tool grants. Model, thinking level and mode are
 * left out because an open chat shows them and can change them itself.
 */
export function botSetupFingerprint(bot: Pick<Bot, "soul" | "memory" | "skillIds" | "mcpServerIds" | "alwaysAllow">): string {
  const sorted = (values: readonly string[]) => [...values].sort();
  const text = JSON.stringify([bot.soul.trim(), bot.memory, sorted(bot.skillIds), sorted(bot.mcpServerIds), sorted(bot.alwaysAllow)]);
  // FNV-1a: enough to notice a change, short enough for a label.
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** How an open chat differs from its bot's current settings, which only new chats pick up. */
export interface ChatSettingsDrift {
  /** The chat runs on another provider than the bot now uses. */
  provider: boolean;
  /** The soul, memory, skills, MCP servers or tool grants changed since the chat started. */
  setup: boolean;
}

/** Null while the chat matches, or for chats started before the setup label existed and on the same provider. */
export function chatSettingsDrift(
  bot: Pick<Bot, "provider" | "soul" | "memory" | "skillIds" | "mcpServerIds" | "alwaysAllow">,
  agent: { provider?: string | null; labels?: Readonly<Record<string, string>> | null } | null | undefined,
): ChatSettingsDrift | null {
  if (!agent) return null;
  const provider = !!agent.provider && agent.provider !== bot.provider;
  const started = agent.labels?.[SETUP_LABEL];
  const setup = !!started && started !== botSetupFingerprint(bot);
  return provider || setup ? { provider, setup } : null;
}

/** Creates a configured chat in the bot's workspace and optionally sends its first message. */
export async function startBotChat(api: ChatApi, input: StartChatInput): Promise<string> {
  const { bot } = input;
  const model = bot.model ?? (await resolveDefaultModel(api, bot.provider));
  const pinned = input.workspaceId ? await pinnedBotWorkspace(api, input.workspaceId, bot, input.placement) : null;
  const workspace = pinned ?? (await ensureBotWorkspace(api, bot, input.placement));
  if (pinned) await tagBotWorkspace(pinned, bot.id);
  const agent = await workspace.agents.create({
    ...(input.agentId ? { agentId: input.agentId } : {}),
    // A background workspace alone still raises Paseo's native agent-finished attention;
    // the agent-level flag suppresses it so Bots' notify policy owns bot notifications.
    ...(bot.chatWorkspace !== "visible" ? { background: true } : {}),
    config: buildAgentConfig(bot, input.library, model, input.systemPrompt, input.plugin, input.options),
    labels: { [BOT_LABEL]: bot.id, [SETUP_LABEL]: botSetupFingerprint(bot), ...input.labels },
    ...(input.metadata ? { metadata: input.metadata } : {}),
    ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
    ...(input.title ? { title: input.title.slice(0, MAX_TITLE_CHARS) } : {}),
    ...(input.images?.length ? { images: input.images } : {}),
    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
    ...(input.clientMessageId ? { clientMessageId: input.clientMessageId } : {}),
  });
  return agent.id;
}

export async function resolveDefaultModel(api: ChatApi, provider: string): Promise<string> {
  const snapshot = await api.providers.snapshot();
  const entry = expandProviderSnapshotEntries(snapshot).find((candidate) => candidate.provider === provider);
  const model = defaultModelId(entry?.models ?? []);
  if (!model) throw new Error(`${provider} has no models available. Pick a model in the bot's settings.`);
  return model;
}

export interface ProviderSummary {
  provider: string;
  label?: string;
  models?: readonly { id: string; label?: string; isDefault?: boolean; isSelectable?: boolean }[];
}

const CLI_LABELS: Record<AutoRename["cli"], string> = {
  claude: "Claude CLI",
  codex: "Codex CLI",
  gemini: "Gemini CLI",
};

/** Short readable "Provider · Model" label, resolving the provider's default when modelId is unset. */
export function formatProviderModel(
  providerId: string,
  modelId: string | null | undefined,
  providers: readonly ProviderSummary[] | undefined,
): string {
  const entry = providers?.find((candidate) => candidate.provider === providerId);
  const providerLabel = entry?.label ?? providerId;
  const resolvedId = modelId || defaultModelId(entry?.models ?? []);
  const modelLabel = resolvedId ? (entry?.models?.find((model) => model.id === resolvedId)?.label ?? resolvedId) : null;
  if (!modelLabel) return providerLabel;
  if (modelLabel.toLowerCase().includes(providerLabel.toLowerCase())) return modelLabel;
  return `${providerLabel} · ${modelLabel}`;
}

/** Short label naming the actual model or CLI Auto-rename will run with. */
export function autoRenameModelLabel(
  autoRename: AutoRename,
  providers: readonly ProviderSummary[] | undefined,
  options: {
    bot?: Pick<Bot, "provider" | "model">;
    defaultLabel: string;
    botModelLabel: string;
    formatBotModel(model: string): string;
  },
): string {
  if (autoRename.engine === "cli") {
    const cli = CLI_LABELS[autoRename.cli];
    const model = autoRename.cliModel.trim();
    return `${cli} · ${model || options.defaultLabel}`;
  }
  if (autoRename.provider) {
    return formatProviderModel(autoRename.provider, autoRename.model, providers);
  }
  if (options.bot) {
    return options.formatBotModel(formatProviderModel(options.bot.provider, options.bot.model, providers));
  }
  return options.botModelLabel;
}
