import { defaultModel, type Bot } from "../../../shared/bot";
import type { ChatConfigPatch } from "../../../shared/rpc";
import { isImeComposing, type ComposerKeyEvent } from "./logic";

export type { ChatConfigPatch };

export interface ChatControlOverride {
  provider?: string;
  model?: string | null;
  thinkingOptionId?: string | null;
  modeId?: string | null;
  options?: Record<string, unknown>;
}

export interface StagedProviderSwitch {
  provider: string;
  model: string | null;
  thinkingOptionId: string | null;
  modeId: string | null;
  options?: Record<string, unknown>;
}

export interface PickerAgentProfile {
  id: string;
  name: string;
  provider: string;
  model?: string | null;
  modeId?: string | null;
  thinkingOptionId?: string | null;
  color?: string | null;
  options?: Record<string, unknown>;
}

export type ProviderOptionControl =
  | {
      type: "toggle";
      key: string;
      label: string;
      description?: string;
      tooltip?: string;
      icon?: string;
      defaultValue?: boolean;
    }
  | {
      type: "select";
      key: string;
      label: string;
      description?: string;
      tooltip?: string;
      icon?: string;
      desktopTrigger?: "label" | "icon";
      defaultValue?: string;
      choices: readonly { value: string; label: string; description?: string }[];
    };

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
  colorTier?: string;
  isUnattended?: boolean;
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
  archivedAt?: string | null;
  controls?: readonly ProviderOptionControl[] | null;
  options?: Record<string, unknown> | null;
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
  optionControls: readonly ProviderOptionControl[];
  optionValues: Record<string, unknown>;
  /** True when the live chat has a pending cross-provider switch staged for the next send. */
  isStagedSwitch?: boolean;
  /** True for drafts (any host), staged switches, and open local chats that aren't closed. */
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
  bot: Pick<Bot, "provider" | "model" | "thinkingOptionId" | "modeId"> & { options?: Record<string, unknown> };
  agent?: LiveAgentControlState | null;
  providerEntry?: ProviderCatalogEntry | null;
  draftOverride?: ChatControlOverride | null;
  stagedSwitch?: StagedProviderSwitch | null;
  draftControls?: { controls?: readonly ProviderOptionControl[]; options?: Record<string, unknown> } | null;
  isLocal: boolean;
  fallbackModelLabel: string;
}): ResolvedChatControls {
  const { bot, agent, providerEntry, draftOverride, stagedSwitch, draftControls, isLocal, fallbackModelLabel } = input;
  const activeStaged =
    agent && isLocal && !agent.archivedAt && stagedSwitch && stagedSwitch.provider !== agent.provider
      ? stagedSwitch
      : null;
  const providerId = activeStaged?.provider || agent?.provider || draftOverride?.provider || bot.provider;
  const sameProvider = providerId === bot.provider;
  const models = (providerEntry?.models ?? []).filter((model) => model.isSelectable !== false);
  const fallback = defaultModel(models)?.model;

  let modelId: string | null;
  let thinkingOptions: readonly ProviderThinkingOption[];
  let thinkingOptionId: string | null;
  let modes: readonly ProviderModeOption[];
  let modeId: string | null;
  let canEdit: boolean;
  let readOnlyReason: "remote" | "closed" | null;

  if (activeStaged) {
    modelId = activeStaged.model ?? fallback?.id ?? null;
    const selectedModel = modelId ? models.find((model) => model.id === modelId) : fallback;
    thinkingOptions = selectedModel?.thinkingOptions ?? [];
    thinkingOptionId =
      thinkingOptions.length > 0
        ? (activeStaged.thinkingOptionId && thinkingOptions.some((option) => option.id === activeStaged.thinkingOptionId)
            ? activeStaged.thinkingOptionId
            : defaultThinkingId(selectedModel))
        : null;
    modes = providerEntry?.modes ?? [];
    modeId =
      activeStaged.modeId && (modes.length === 0 || modes.some((mode) => mode.id === activeStaged.modeId))
        ? activeStaged.modeId
        : (providerEntry?.defaultModeId ?? modes[0]?.id ?? null);
    canEdit = true;
    readOnlyReason = null;
  } else if (agent) {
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
    const archived = Boolean(agent.archivedAt);
    canEdit = isLocal && !archived;
    readOnlyReason = archived ? "closed" : !isLocal ? "remote" : null;
  } else {
    modelId = draftOverride?.model !== undefined ? draftOverride.model : (sameProvider ? bot.model : null) ?? fallback?.id ?? null;
    const selectedModel = modelId ? models.find((model) => model.id === modelId) : fallback;
    thinkingOptions = selectedModel?.thinkingOptions ?? [];
    thinkingOptionId =
      thinkingOptions.length > 0
        ? (draftOverride?.thinkingOptionId !== undefined
            ? (sameProvider || draftOverride.thinkingOptionId === null || thinkingOptions.some((option) => option.id === draftOverride.thinkingOptionId)
                ? draftOverride.thinkingOptionId
                : defaultThinkingId(selectedModel))
            : sameProvider && bot.thinkingOptionId && thinkingOptions.some((option) => option.id === bot.thinkingOptionId)
              ? bot.thinkingOptionId
              : defaultThinkingId(selectedModel))
        : null;
    modes = providerEntry?.modes ?? [];
    const inheritedMode = sameProvider || (bot.modeId && modes.some((mode) => mode.id === bot.modeId)) ? bot.modeId : null;
    modeId = draftOverride?.modeId !== undefined ? draftOverride.modeId : (inheritedMode ?? providerEntry?.defaultModeId ?? modes[0]?.id ?? null);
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

  const optionControls: readonly ProviderOptionControl[] =
    !agent || activeStaged ? (draftControls?.controls ?? []) : (agent.controls ?? []);
  const optionValues: Record<string, unknown> = activeStaged
    ? { ...(draftControls?.options ?? {}), ...(activeStaged.options ?? {}) }
    : !agent
      ? { ...(draftControls?.options ?? {}), ...(sameProvider ? (bot.options ?? {}) : {}), ...(draftOverride?.options ?? {}) }
      : { ...(agent.options ?? {}) };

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
    optionControls,
    optionValues,
    ...(activeStaged ? { isStagedSwitch: true } : {}),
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

/** Matches Paseo's `isUnattendedMode` check for modes like Antigravity/Codex `full-access`. */
export function isUnattendedMode(
  mode: ProviderModeOption,
  providerModes?: readonly ProviderModeOption[],
): boolean {
  if (mode.isUnattended !== undefined) return mode.isUnattended === true;
  const catalogMatch = providerModes?.find((entry) => entry.id === mode.id);
  if (catalogMatch?.isUnattended !== undefined) return catalogMatch.isUnattended === true;
  return (catalogMatch?.colorTier ?? mode.colorTier) === "dangerous";
}

/**
 * Picks the next mode for `Shift+Tab` cycling. While a turn or permission prompt is active and
 * the chat isn't already in an unattended mode, ACP runtimes reject switching into `full-access`,
 * so we skip unattended modes to avoid stalling the cycle instead of looping into an error.
 */
export function nextCycleModeId(
  modes: readonly ProviderModeOption[],
  currentId: string | null,
  options?: { skipUnattended?: boolean; providerModes?: readonly ProviderModeOption[] },
): string | null {
  if (modes.length < 2) return null;
  if (options?.skipUnattended) {
    const currentMode = currentId ? modes.find((mode) => mode.id === currentId) : undefined;
    if (!currentMode || !isUnattendedMode(currentMode, options.providerModes)) {
      const attended = modes.filter((mode) => !isUnattendedMode(mode, options.providerModes));
      if (attended.length >= 2) return nextCycleId(attended, currentId);
    }
  }
  return nextCycleId(modes, currentId);
}

/** Overlays in-flight optimistic live config changes onto resolved composer controls. */
export function applyOptimisticControlPatch(
  controls: ResolvedChatControls,
  patch: ChatConfigPatch | null | undefined,
): ResolvedChatControls {
  if (!patch) return controls;
  const modelId = patch.modelId !== undefined ? patch.modelId : controls.modelId;
  const selectedModel = modelId ? controls.models.find((model) => model.id === modelId) : undefined;
  const thinkingOptions = patch.modelId !== undefined ? (selectedModel?.thinkingOptions ?? []) : controls.thinkingOptions;
  const thinkingOptionId =
    thinkingOptions.length > 0
      ? (patch.thinkingOptionId !== undefined ? patch.thinkingOptionId : controls.thinkingOptionId)
      : null;
  const modeId = patch.modeId !== undefined ? patch.modeId : controls.modeId;
  return {
    ...controls,
    modelId,
    modelLabel: (modelId ? controls.models.find((model) => model.id === modelId)?.label : undefined) ?? modelId ?? controls.modelLabel,
    thinkingOptions,
    thinkingOptionId,
    thinkingLabel:
      thinkingOptions.length > 0
        ? ((thinkingOptionId ? thinkingOptions.find((option) => option.id === thinkingOptionId)?.label : undefined) ?? thinkingOptionId ?? null)
        : null,
    modeId,
    modeLabel: (modeId ? controls.modes.find((mode) => mode.id === modeId)?.label : undefined) ?? modeId ?? null,
  };
}

/** Lucide icon matching Paseo's mode control affordances. */
export function modeIconName(modeId: string | null): string {
  if (!modeId) return "Shield";
  if (/plan/i.test(modeId)) return "ShieldEllipsis";
  if (/full|bypass|yolo|danger|unrestricted/i.test(modeId)) return "ShieldAlert";
  if (/auto|accept|edit/i.test(modeId)) return "ShieldCheck";
  return "Shield";
}

export type ComposerControlShortcut = "model" | "effort" | "mode";

/** Matches Paseo's default shortcuts (`Mod+/`, `Mod+Shift+/`, `Shift+Tab`) inside the composer. */
export function resolveComposerControlShortcut(
  key: ComposerKeyEvent & { code?: string; altKey?: boolean; defaultPrevented?: boolean },
): ComposerControlShortcut | null {
  if (isImeComposing(key) || key.defaultPrevented) return null;
  const mod = Boolean(key.metaKey || key.ctrlKey);
  if (!mod && !key.altKey && key.shiftKey && (key.key === "Tab" || key.code === "Tab")) return "mode";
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

/** Builds a full draft override when selecting a model across any enabled provider. */
export function resolveProviderSelection(
  providerId: string,
  modelId: string,
  currentModeId: string | null,
  currentThinkingId: string | null,
  providers: readonly ProviderCatalogEntry[],
): ChatControlOverride {
  const entry = providers.find((candidate) => candidate.provider === providerId);
  const models = (entry?.models ?? []).filter((model) => model.isSelectable !== false);
  const targetModel = models.find((model) => model.id === modelId);
  const thinkingOptions = targetModel?.thinkingOptions ?? [];
  const thinkingOptionId =
    thinkingOptions.length > 0
      ? (currentThinkingId && thinkingOptions.some((option) => option.id === currentThinkingId)
          ? currentThinkingId
          : defaultThinkingId(targetModel))
      : null;
  const modes = entry?.modes ?? [];
  const modeId =
    currentModeId && modes.some((mode) => mode.id === currentModeId)
      ? currentModeId
      : (entry?.defaultModeId ?? modes[0]?.id ?? null);
  return { provider: providerId, model: modelId, thinkingOptionId, modeId };
}

/** Resolves an agent profile into a complete draft override for new chats. */
export function profileDraftOverride(
  profile: PickerAgentProfile,
  providers: readonly ProviderCatalogEntry[],
): ChatControlOverride {
  const entry = providers.find((candidate) => candidate.provider === profile.provider);
  const models = (entry?.models ?? []).filter((model) => model.isSelectable !== false);
  const model = profile.model ?? defaultModel(models)?.model.id ?? null;
  const targetModel = model ? models.find((candidate) => candidate.id === model) : undefined;
  const thinkingOptions = targetModel?.thinkingOptions ?? [];
  const thinkingOptionId =
    thinkingOptions.length > 0
      ? (profile.thinkingOptionId && thinkingOptions.some((option) => option.id === profile.thinkingOptionId)
          ? profile.thinkingOptionId
          : defaultThinkingId(targetModel))
      : null;
  const modes = entry?.modes ?? [];
  const modeId =
    profile.modeId && (modes.length === 0 || modes.some((mode) => mode.id === profile.modeId))
      ? profile.modeId
      : (entry?.defaultModeId ?? modes[0]?.id ?? null);
  return {
    provider: profile.provider,
    model,
    thinkingOptionId,
    modeId,
    ...(profile.options && Object.keys(profile.options).length > 0 ? { options: { ...profile.options } } : {}),
  };
}

/** Resolves a same-provider agent profile into a live chat `ChatConfigPatch`, or null for other providers. */
export function profileLivePatch(
  profile: PickerAgentProfile,
  controls: ResolvedChatControls,
): ChatConfigPatch | null {
  if (profile.provider !== controls.providerId) return null;
  const modelId = profile.model ?? defaultModel(controls.models)?.model.id ?? controls.modelId ?? null;
  const targetModel = modelId ? controls.models.find((candidate) => candidate.id === modelId) : undefined;
  const thinkingOptions = targetModel?.thinkingOptions ?? [];
  const thinkingOptionId =
    thinkingOptions.length > 0
      ? (profile.thinkingOptionId && thinkingOptions.some((option) => option.id === profile.thinkingOptionId)
          ? profile.thinkingOptionId
          : defaultThinkingId(targetModel))
      : null;
  const modeId =
    profile.modeId && (controls.modes.length === 0 || controls.modes.some((mode) => mode.id === profile.modeId))
      ? profile.modeId
      : null;
  return {
    ...(modelId ? { modelId } : {}),
    ...(thinkingOptionId ? { thinkingOptionId } : {}),
    ...(modeId ? { modeId } : {}),
  };
}

/** Checks whether a profile's settings match the resolved composer controls. */
export function profileMatchesControls(
  profile: PickerAgentProfile,
  controls: Pick<ResolvedChatControls, "providerId" | "modelId" | "thinkingOptionId" | "modeId" | "models">,
  providers: readonly ProviderCatalogEntry[],
): boolean {
  if (profile.provider !== controls.providerId) return false;
  const entry = providers.find((candidate) => candidate.provider === profile.provider);
  const models = ((entry?.models ?? controls.models) ?? []).filter((model) => model.isSelectable !== false);
  const expectedModelId = profile.model ?? defaultModel(models)?.model.id ?? null;
  if (expectedModelId !== controls.modelId) return false;
  if (profile.thinkingOptionId && profile.thinkingOptionId !== controls.thinkingOptionId) return false;
  if (profile.modeId && profile.modeId !== controls.modeId) return false;
  return true;
}

/** Concise metadata subtitle shown beside or under a profile name in the picker. */
export function formatPickerProfileSummary(
  profile: PickerAgentProfile,
  providers: readonly ProviderCatalogEntry[],
  fallbackModelLabel: string,
): string {
  const entry = providers.find((candidate) => candidate.provider === profile.provider);
  const providerLabel = entry?.label ?? profile.provider;
  const models = (entry?.models ?? []).filter((model) => model.isSelectable !== false);
  const resolvedModelId = profile.model ?? defaultModel(models)?.model.id ?? null;
  const modelEntry = resolvedModelId ? models.find((candidate) => candidate.id === resolvedModelId) : undefined;
  const modelLabel = modelEntry?.label ?? resolvedModelId ?? fallbackModelLabel;
  const thinkingLabel = profile.thinkingOptionId
    ? (modelEntry?.thinkingOptions?.find((option) => option.id === profile.thinkingOptionId)?.label ?? profile.thinkingOptionId)
    : null;
  const modeLabel = profile.modeId
    ? (entry?.modes?.find((mode) => mode.id === profile.modeId)?.label ?? profile.modeId)
    : null;
  return [providerLabel, modelLabel, thinkingLabel, modeLabel].filter(Boolean).join(" · ");
}

/** Applies a toolbar patch onto an active staged provider switch. */
export function stagedSwitchFromPatch(
  current: StagedProviderSwitch,
  patch: ChatConfigPatch,
  models: readonly ProviderModelOption[],
): StagedProviderSwitch {
  const nextModel = patch.modelId !== undefined ? patch.modelId : current.model;
  const clearsThinking =
    patch.modelId !== undefined &&
    patch.thinkingOptionId === undefined &&
    !(models.find((model) => model.id === patch.modelId)?.thinkingOptions?.length);
  return {
    provider: current.provider,
    model: nextModel,
    thinkingOptionId:
      patch.thinkingOptionId !== undefined
        ? patch.thinkingOptionId
        : clearsThinking
          ? null
          : current.thinkingOptionId,
    modeId: patch.modeId !== undefined ? patch.modeId : current.modeId,
    ...(current.options ? { options: current.options } : {}),
  };
}

/**
 * Merges a draft toolbar or profile/provider patch onto the current draft override.
 * Provider/profile switches (`patch.provider !== undefined`) drop stale options from the previous
 * provider or profile unless the patch explicitly supplies new `options`.
 */
export function mergeDraftOverride(
  current: ChatControlOverride,
  patch: ChatControlOverride,
  _baseProvider?: string,
): ChatControlOverride {
  const next: ChatControlOverride = { ...current, ...patch };
  if (patch.provider !== undefined && patch.options === undefined) {
    delete next.options;
  }
  return next;
}

/** Applies unsent draft toolbar overrides onto the bot config passed to `startBotChat`. */
export function applyDraftOverrideToBot(bot: Bot, override: ChatControlOverride | null | undefined): Bot {
  if (!override) return bot;
  return {
    ...bot,
    ...(override.provider !== undefined ? { provider: override.provider } : {}),
    ...(override.model !== undefined ? { model: override.model } : {}),
    ...(override.thinkingOptionId !== undefined ? { thinkingOptionId: override.thinkingOptionId } : {}),
    ...(override.modeId !== undefined ? { modeId: override.modeId } : {}),
    // The bot's saved options belong to its own provider.
    ...(override.provider !== undefined && override.provider !== bot.provider ? { options: {} } : {}),
  };
}
