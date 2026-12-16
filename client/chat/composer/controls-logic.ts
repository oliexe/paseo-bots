import { defaultModel, type Bot } from "../../../shared/bot";
import type { ChatConfigPatch } from "../../../shared/rpc";
import { isImeComposing, type ComposerKeyEvent } from "./logic";

export type { ChatConfigPatch };

export interface ChatControlOverride {
  model?: string | null;
  thinkingOptionId?: string | null;
  modeId?: string | null;
}

export interface ProviderThinkingOption {
  id: string;
  label: string;
  isDefault?: boolean;
}

export interface ProviderModelOption {
  id: string;
  label: string;
  isDefault?: boolean;
  isSelectable?: boolean;
  thinkingOptions?: readonly ProviderThinkingOption[];
  defaultThinkingOptionId?: string;
}

export interface ProviderModeOption {
  id: string;
  label: string;
  description?: string;
}

export interface ProviderCatalogEntry {
  provider: string;
  label?: string;
  models?: readonly ProviderModelOption[];
  modes?: readonly ProviderModeOption[];
  defaultModeId?: string | null;
}

export interface LiveAgentControlState {
  provider: string;
  model: string | null;
  thinkingOptionId?: string | null;
  effectiveThinkingOptionId?: string | null;
  currentModeId: string | null;
  availableModes?: readonly ProviderModeOption[];
  runtimeInfo?: {
    model?: string | null;
    modeId?: string | null;
    thinkingOptionId?: string | null;
  } | null;
  status: string;
}

export interface ResolvedChatControls {
  providerId: string;
  models: readonly ProviderModelOption[];
  modelId: string | null;
  modelLabel: string;
  thinkingOptions: readonly ProviderThinkingOption[];
  thinkingOptionId: string | null;
  thinkingLabel: string | null;
  modes: readonly ProviderModeOption[];
  modeId: string | null;
  modeLabel: string | null;
  /** True for drafts (any host) and open local chats that aren't closed. */
  canEdit: boolean;
  readOnlyReason: "remote" | "closed" | null;
}

function defaultThinkingId(model: ProviderModelOption | undefined): string | null {
  if (!model?.thinkingOptions?.length) return null;
  return (
    model.defaultThinkingOptionId ??
    model.thinkingOptions.find((option) => option.isDefault)?.id ??
    model.thinkingOptions[0]?.id ??
    null
  );
}

/**
 * Resolves the controls shown in the composer toolbar.
 * Open chats always reflect the agent's live runtime values (rather than saved bot settings);
 * drafts combine the bot's configured defaults with any unsent per-draft overrides.
 */
export function resolveChatControls(input: {
  bot: Pick<Bot, "provider" | "model" | "thinkingOptionId" | "modeId">;
  agent?: LiveAgentControlState | null;
  providerEntry?: ProviderCatalogEntry | null;
  draftOverride?: ChatControlOverride | null;
  isLocal: boolean;
  fallbackModelLabel: string;
}): ResolvedChatControls {
  const { bot, agent, providerEntry, draftOverride, isLocal, fallbackModelLabel } = input;
  const providerId = agent?.provider || bot.provider;
  const models = (providerEntry?.models ?? []).filter((model) => model.isSelectable !== false);
  const fallback = defaultModel(models)?.model;

  let modelId: string | null;
  let thinkingOptions: readonly ProviderThinkingOption[];
  let thinkingOptionId: string | null;
  let modes: readonly ProviderModeOption[];
  let modeId: string | null;
  let canEdit: boolean;
  let readOnlyReason: "remote" | "closed" | null;

  if (agent) {
    modelId = agent.model ?? agent.runtimeInfo?.model ?? null;
    // If a live model id isn't in the catalog, don't fall back to another model's thinking options.
    const selectedModel = modelId ? models.find((model) => model.id === modelId) : fallback;
    thinkingOptions = selectedModel?.thinkingOptions ?? [];
    thinkingOptionId =
      thinkingOptions.length > 0
        ? (agent.thinkingOptionId ??
          agent.effectiveThinkingOptionId ??
          agent.runtimeInfo?.thinkingOptionId ??
          defaultThinkingId(selectedModel))
        : null;
    modes = agent.availableModes?.length ? agent.availableModes : (providerEntry?.modes ?? []);
    modeId = agent.currentModeId ?? agent.runtimeInfo?.modeId ?? providerEntry?.defaultModeId ?? modes[0]?.id ?? null;
    canEdit = isLocal && agent.status !== "closed";
    readOnlyReason = agent.status === "closed" ? "closed" : !isLocal ? "remote" : null;
  } else {
    modelId = draftOverride?.model !== undefined ? draftOverride.model : (bot.model ?? fallback?.id ?? null);
    const selectedModel = modelId ? models.find((model) => model.id === modelId) : fallback;
    thinkingOptions = selectedModel?.thinkingOptions ?? [];
    thinkingOptionId =
      thinkingOptions.length > 0
        ? (draftOverride?.thinkingOptionId !== undefined
            ? draftOverride.thinkingOptionId
            : bot.thinkingOptionId && thinkingOptions.some((option) => option.id === bot.thinkingOptionId)
              ? bot.thinkingOptionId
              : defaultThinkingId(selectedModel))
        : null;
    modes = providerEntry?.modes ?? [];
    modeId = draftOverride?.modeId !== undefined ? draftOverride.modeId : (bot.modeId ?? providerEntry?.defaultModeId ?? modes[0]?.id ?? null);
    canEdit = true;
    readOnlyReason = null;
  }

  const modelLabel =
    (modelId ? models.find((model) => model.id === modelId)?.label : undefined) ??
    modelId ??
    fallbackModelLabel;
  const thinkingLabel =
    thinkingOptions.length > 0
      ? ((thinkingOptionId ? thinkingOptions.find((option) => option.id === thinkingOptionId)?.label : undefined) ??
          thinkingOptionId ??
          null)
      : null;
  const modeLabel =
    (modeId ? modes.find((mode) => mode.id === modeId)?.label : undefined) ?? modeId ?? null;

  return {
    providerId,
    models,
    modelId,
    modelLabel,
    thinkingOptions,
    thinkingOptionId,
    thinkingLabel,
    modes,
    modeId,
    modeLabel,
    canEdit,
    readOnlyReason,
  };
}

/**
 * Builds the config patch when picking a new model.
 * Never emits `thinkingOptionId: null` for models without thinking options because ACP providers
 * reject clearing `thought_level` when none exists.
 */
export function modelSelectionPatch(
  nextModelId: string,
  currentThinkingId: string | null,
  models: readonly ProviderModelOption[],
): ChatConfigPatch {
  const nextModel = models.find((model) => model.id === nextModelId);
  const nextOptions = nextModel?.thinkingOptions ?? [];
  if (nextOptions.length === 0) return { modelId: nextModelId };
  if (currentThinkingId && nextOptions.some((option) => option.id === currentThinkingId)) {
    return { modelId: nextModelId };
  }
  const fallback =
    nextModel?.defaultThinkingOptionId ??
    nextOptions.find((option) => option.isDefault)?.id ??
    nextOptions[0]?.id;
  return fallback ? { modelId: nextModelId, thinkingOptionId: fallback } : { modelId: nextModelId };
}

/** Returns the next option id in cyclic order, or null when cycling wouldn't change anything. */
export function nextCycleId(options: readonly { id: string }[], currentId: string | null): string | null {
  if (options.length < 2) return null;
  const index = options.findIndex((option) => option.id === currentId);
  return options[(index + 1) % options.length]!.id;
}

/** Lucide icon matching Paseo's mode control affordances. */
export function modeIconName(modeId: string | null): string {
  if (!modeId) return "Shield";
  if (/plan/i.test(modeId)) return "ShieldEllipsis";
  if (/full|bypass|yolo|danger|unrestricted/i.test(modeId)) return "ShieldAlert";
  if (/auto|accept|edit/i.test(modeId)) return "ShieldCheck";
  return "Shield";
}

export type ComposerControlShortcut = "model" | "effort";

/** Matches Paseo's default shortcuts (`Mod+/`, `Mod+Shift+/`) inside the composer. */
export function resolveComposerControlShortcut(
  key: ComposerKeyEvent & { code?: string; altKey?: boolean; defaultPrevented?: boolean },
): ComposerControlShortcut | null {
  if (isImeComposing(key) || key.defaultPrevented) return null;
  const mod = Boolean(key.metaKey || key.ctrlKey);
  const isSlash = key.key === "/" || key.key === "?" || key.code === "Slash";
  if (mod && !key.altKey && isSlash) return key.shiftKey ? "effort" : "model";
  return null;
}

/**
 * Turns a toolbar patch into an unsent draft override. Unlike a live chat, a draft starts from the
 * bot's saved thinking level, so a model without thinking levels must clear it explicitly or the
 * saved level would reach the new model when the chat starts.
 */
export function draftOverrideFromPatch(
  patch: ChatConfigPatch,
  models: readonly ProviderModelOption[],
): ChatControlOverride {
  const clearsThinking =
    patch.modelId !== undefined &&
    patch.thinkingOptionId === undefined &&
    !(models.find((model) => model.id === patch.modelId)?.thinkingOptions?.length);
  return {
    ...(patch.modelId !== undefined ? { model: patch.modelId } : {}),
    ...(patch.thinkingOptionId !== undefined ? { thinkingOptionId: patch.thinkingOptionId } : {}),
    ...(clearsThinking ? { thinkingOptionId: null } : {}),
    ...(patch.modeId !== undefined ? { modeId: patch.modeId } : {}),
  };
}

/** Applies unsent draft toolbar overrides onto the bot config passed to `startBotChat`. */
export function applyDraftOverrideToBot(bot: Bot, override: ChatControlOverride | null | undefined): Bot {
  if (!override) return bot;
  return {
    ...bot,
    ...(override.model !== undefined ? { model: override.model } : {}),
    ...(override.thinkingOptionId !== undefined ? { thinkingOptionId: override.thinkingOptionId } : {}),
    ...(override.modeId !== undefined ? { modeId: override.modeId } : {}),
  };
}
