import { describe, expect, it } from "vitest";
import {
  applyDraftOverrideToBot,
  applyOptimisticControlPatch,
  draftOverrideFromPatch,
  formatPickerProfileSummary,
  isUnattendedMode,
  mergeDraftOverride,
  modeIconName,
  modelSelectionPatch,
  nextCycleId,
  nextCycleModeId,
  profileDraftOverride,
  profileLivePatch,
  profileMatchesControls,
  resolveChatControls,
  resolveComposerControlShortcut,
  resolveProviderSelection,
  stagedSwitchFromPatch,
  type PickerAgentProfile,
  type ProviderCatalogEntry,
  type ProviderOptionControl,
} from "../client/chat/composer/controls-logic";
import {
  COMPOSER_PREFS_KEY,
  readRememberedBotSelection,
  writeRememberedBotSelection,
} from "../client/chat/composer/preferences";
import { makeBot } from "./helpers";

const entry: ProviderCatalogEntry = {
  provider: "antigravity",
  label: "Antigravity",
  defaultModeId: "auto",
  modes: [
    { id: "default", label: "Default" },
    { id: "auto", label: "Auto" },
    { id: "plan", label: "Plan" },
    { id: "full-access", label: "Full access" },
  ],
  models: [
    {
      id: "gemini-4-neon",
      label: "Gemini 4 Neon",
      isDefault: true,
      defaultThinkingOptionId: "high",
      thinkingOptions: [
        { id: "low", label: "Low" },
        { id: "medium", label: "Medium" },
        { id: "high", label: "High", isDefault: true },
      ],
    },
    {
      id: "gemini-pro-orchestrator-neon",
      label: "Orchestrator (Neon)",
      thinkingOptions: [],
    },
    {
      id: "claude-opus-5-5",
      label: "Opus 5.5",
      defaultThinkingOptionId: "medium",
      thinkingOptions: [
        { id: "medium", label: "Medium", isDefault: true },
        { id: "max", label: "Max" },
      ],
    },
    {
      id: "hidden-model",
      label: "Hidden",
      isSelectable: false,
    },
  ],
};

describe("composer chat controls logic", () => {
  it("resolves live runtime state for active chats even when bot settings diverge (#54)", () => {
    const bot = makeBot({
      provider: "antigravity",
      model: "claude-opus-5-5",
      thinkingOptionId: "max",
      modeId: "plan",
    });
    const resolved = resolveChatControls({
      bot,
      agent: {
        provider: "antigravity",
        model: "gemini-4-neon",
        thinkingOptionId: "low",
        currentModeId: "auto",
        status: "idle",
      },
      providerEntry: entry,
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(resolved.modelId).toBe("gemini-4-neon");
    expect(resolved.modelLabel).toBe("Gemini 4 Neon");
    expect(resolved.thinkingOptionId).toBe("low");
    expect(resolved.thinkingLabel).toBe("Low");
    expect(resolved.modeId).toBe("auto");
    expect(resolved.modeLabel).toBe("Auto");
    expect(resolved.models.map((model) => model.id)).not.toContain("hidden-model");
    expect(resolved.canEdit).toBe(true);
    expect(resolved.readOnlyReason).toBeNull();
  });

  it("marks delegated cross-host active chats and closed chats read-only while drafts stay editable", () => {
    const bot = makeBot({ provider: "antigravity", model: "gemini-4-neon", thinkingOptionId: "high", modeId: "auto" });
    const remoteActive = resolveChatControls({
      bot,
      agent: { provider: "antigravity", model: "gemini-4-neon", currentModeId: "auto", status: "idle" },
      providerEntry: entry,
      isLocal: false,
      fallbackModelLabel: "Default",
    });
    expect(remoteActive.canEdit).toBe(false);
    expect(remoteActive.readOnlyReason).toBe("remote");

    const dormantClosed = resolveChatControls({
      bot,
      agent: { provider: "antigravity", model: "gemini-4-neon", currentModeId: "auto", status: "closed", archivedAt: null },
      providerEntry: entry,
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(dormantClosed.canEdit).toBe(true);
    expect(dormantClosed.readOnlyReason).toBeNull();

    const archivedActive = resolveChatControls({
      bot,
      agent: {
        provider: "antigravity",
        model: "gemini-4-neon",
        currentModeId: "auto",
        status: "closed",
        archivedAt: "2026-12-16T00:00:00Z",
      },
      providerEntry: entry,
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(archivedActive.canEdit).toBe(false);
    expect(archivedActive.readOnlyReason).toBe("closed");

    const remoteDraft = resolveChatControls({
      bot,
      agent: null,
      providerEntry: entry,
      draftOverride: { model: "claude-opus-5-5", thinkingOptionId: "max", modeId: "plan" },
      isLocal: false,
      fallbackModelLabel: "Default",
    });
    expect(remoteDraft.canEdit).toBe(true);
    expect(remoteDraft.modelId).toBe("claude-opus-5-5");
    expect(remoteDraft.thinkingOptionId).toBe("max");
    expect(remoteDraft.modeId).toBe("plan");
  });

  it("builds model switch patches without clearing thought_level on models lacking thinking options", () => {
    const models = entry.models!;
    // Switching to Orchestrator (no thinkingOptions) must NOT send thinkingOptionId: null.
    expect(modelSelectionPatch("gemini-pro-orchestrator-neon", "high", models)).toEqual({
      modelId: "gemini-pro-orchestrator-neon",
    });
    // Switching to Opus 5.5 keeps compatible thinkingOptionId ("medium").
    expect(modelSelectionPatch("claude-opus-5-5", "medium", models)).toEqual({
      modelId: "claude-opus-5-5",
    });
    // Switching from "high" (unsupported on Opus) picks Opus's default ("medium").
    expect(modelSelectionPatch("claude-opus-5-5", "high", models)).toEqual({
      modelId: "claude-opus-5-5",
      thinkingOptionId: "medium",
    });
  });

  it("clears the saved thinking level in a draft when the new model has none", () => {
    const models = entry.models!;
    expect(draftOverrideFromPatch({ modelId: "gemini-pro-orchestrator-neon" }, models)).toEqual({
      model: "gemini-pro-orchestrator-neon",
      thinkingOptionId: null,
    });
    // A model with thinking levels keeps whatever modelSelectionPatch decided.
    expect(draftOverrideFromPatch({ modelId: "claude-opus-5-5" }, models)).toEqual({ model: "claude-opus-5-5" });
    expect(draftOverrideFromPatch({ modelId: "claude-opus-5-5", thinkingOptionId: "medium" }, models)).toEqual({
      model: "claude-opus-5-5",
      thinkingOptionId: "medium",
    });
    expect(draftOverrideFromPatch({ modeId: "plan" }, models)).toEqual({ modeId: "plan" });
    // The bot's saved level never reaches a model without levels.
    const bot = makeBot({ provider: "antigravity", model: "claude-opus-5-5", thinkingOptionId: "high" });
    const started = applyDraftOverrideToBot(bot, draftOverrideFromPatch(modelSelectionPatch("gemini-pro-orchestrator-neon", "high", models), models));
    expect(started.model).toBe("gemini-pro-orchestrator-neon");
    expect(started.thinkingOptionId).toBeNull();
  });

  it("cycles options, picks mode icons, applies draft overrides, and resolves Paseo shortcuts", () => {
    const opts = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(nextCycleId(opts, "a")).toBe("b");
    expect(nextCycleId(opts, "c")).toBe("a");
    expect(nextCycleId(opts, null)).toBe("a");
    expect(nextCycleId([{ id: "only" }], "only")).toBeNull();

    const runtimeModes = [
      { id: "default", label: "Default" },
      { id: "auto", label: "Auto", isUnattended: false },
      { id: "plan", label: "Plan" },
      { id: "full-access", label: "Full access", isUnattended: true, colorTier: "dangerous" },
    ];
    expect(isUnattendedMode(runtimeModes[3]!)).toBe(true);
    expect(isUnattendedMode(runtimeModes[1]!)).toBe(false);
    expect(nextCycleModeId(runtimeModes, "plan", { skipUnattended: false })).toBe("full-access");
    expect(nextCycleModeId(runtimeModes, "plan", { skipUnattended: true })).toBe("default");
    // When already in an unattended mode mid-turn, still advance to the next mode so the user sees the constraint toast.
    expect(nextCycleModeId(runtimeModes, "full-access", { skipUnattended: true })).toBe("default");

    const baseControls = resolveChatControls({
      bot: makeBot({ provider: "antigravity", model: "gemini-4-neon", thinkingOptionId: "high", modeId: "auto" }),
      agent: { provider: "antigravity", model: "gemini-4-neon", thinkingOptionId: "low", currentModeId: "auto", status: "running" },
      providerEntry: entry,
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(applyOptimisticControlPatch(baseControls, { modeId: "plan" })).toMatchObject({
      modeId: "plan",
      modeLabel: "Plan",
    });

    expect(modeIconName("plan")).toBe("ShieldEllipsis");
    expect(modeIconName("full-access")).toBe("ShieldAlert");
    expect(modeIconName("auto")).toBe("ShieldCheck");
    expect(modeIconName("default")).toBe("Shield");

    expect(resolveComposerControlShortcut({ key: "/", metaKey: true })).toBe("model");
    expect(resolveComposerControlShortcut({ key: "?", ctrlKey: true, shiftKey: true, code: "Slash" })).toBe("effort");
    expect(resolveComposerControlShortcut({ key: "Tab", shiftKey: true })).toBe("mode");
    expect(resolveComposerControlShortcut({ key: "Tab" })).toBeNull();
    expect(resolveComposerControlShortcut({ key: "/", metaKey: true, isComposing: true })).toBeNull();
    expect(resolveComposerControlShortcut({ key: "/", metaKey: true, defaultPrevented: true })).toBeNull();

    const base = makeBot({ model: "gemini-4-neon", thinkingOptionId: "high", modeId: "auto" });
    expect(applyDraftOverrideToBot(base, { model: "claude-opus-5-5", modeId: "plan" })).toMatchObject({
      model: "claude-opus-5-5",
      thinkingOptionId: "high",
      modeId: "plan",
    });
  });

  it("hides thinking options when an active chat runs a model absent from the catalog", () => {
    const bot = makeBot({ provider: "antigravity", model: "gemini-4-neon", thinkingOptionId: "high", modeId: "auto" });
    const resolved = resolveChatControls({
      bot,
      agent: {
        provider: "antigravity",
        model: "custom-unlisted-model",
        thinkingOptionId: "high",
        currentModeId: "auto",
        status: "idle",
      },
      providerEntry: entry,
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(resolved.modelId).toBe("custom-unlisted-model");
    expect(resolved.modelLabel).toBe("custom-unlisted-model");
    expect(resolved.thinkingOptions).toEqual([]);
    expect(resolved.thinkingOptionId).toBeNull();
    expect(resolved.thinkingLabel).toBeNull();
  });

  it("uses defaultModel() for unmarked providers on drafts", () => {
    const bot = makeBot({ provider: "unmarked", model: null, thinkingOptionId: null, modeId: null });
    const resolved = resolveChatControls({
      bot,
      agent: null,
      providerEntry: {
        provider: "unmarked",
        models: [
          { id: "hidden", label: "Hidden", isSelectable: false },
          { id: "first-open", label: "First Open", thinkingOptions: [{ id: "auto", label: "Auto" }] },
          { id: "second", label: "Second" },
        ],
      },
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(resolved.modelId).toBe("first-open");
    expect(resolved.modelLabel).toBe("First Open");
    expect(resolved.thinkingOptionId).toBe("auto");
  });

  it("switches providers and applies profiles on drafts, and restricts live profiles to active provider", () => {
    const opencode: ProviderCatalogEntry = {
      provider: "opencode",
      label: "OpenCode",
      defaultModeId: "default",
      modes: [{ id: "default", label: "Default" }],
      models: [
        {
          id: "opencode-go/deepseek-v4.1-flash",
          label: "DeepSeek V4.1 Flash",
          isDefault: true,
          thinkingOptions: [{ id: "medium", label: "Medium", isDefault: true }],
        },
      ],
    };
    const allProviders = [entry, opencode];
    const codingProfile: PickerAgentProfile = {
      id: "prof-coding",
      name: "Coding Fast",
      provider: "opencode",
      model: "opencode-go/deepseek-v4.1-flash",
      modeId: "default",
      thinkingOptionId: "medium",
    };
    const planProfile: PickerAgentProfile = {
      id: "prof-plan",
      name: "Planner",
      provider: "antigravity",
      model: "claude-opus-5-5",
      modeId: "plan",
      thinkingOptionId: "max",
    };

    const crossOverride = resolveProviderSelection(
      "opencode",
      "opencode-go/deepseek-v4.1-flash",
      "plan",
      "high",
      allProviders,
    );
    expect(crossOverride).toEqual({
      provider: "opencode",
      model: "opencode-go/deepseek-v4.1-flash",
      thinkingOptionId: "medium",
      modeId: "default",
    });

    const bot = makeBot({ provider: "antigravity", model: "gemini-4-neon", thinkingOptionId: "high", modeId: "auto" });
    const draftResolved = resolveChatControls({
      bot,
      agent: null,
      providerEntry: opencode,
      draftOverride: profileDraftOverride(codingProfile, allProviders),
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(draftResolved.providerId).toBe("opencode");
    expect(draftResolved.modelId).toBe("opencode-go/deepseek-v4.1-flash");
    expect(draftResolved.thinkingOptionId).toBe("medium");
    expect(draftResolved.modeId).toBe("default");
    expect(profileMatchesControls(codingProfile, draftResolved, allProviders)).toBe(true);
    expect(profileMatchesControls(planProfile, draftResolved, allProviders)).toBe(false);
    expect(formatPickerProfileSummary(codingProfile, allProviders, "Default")).toBe(
      "OpenCode · DeepSeek V4.1 Flash · Medium · Default",
    );

    const startedBot = applyDraftOverrideToBot(bot, draftResolved ? profileDraftOverride(codingProfile, allProviders) : {});
    expect(startedBot).toMatchObject({
      provider: "opencode",
      model: "opencode-go/deepseek-v4.1-flash",
      thinkingOptionId: "medium",
      modeId: "default",
    });

    const liveControls = resolveChatControls({
      bot,
      agent: {
        provider: "antigravity",
        model: "gemini-4-neon",
        thinkingOptionId: "high",
        currentModeId: "auto",
        status: "idle",
      },
      providerEntry: entry,
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(profileLivePatch(codingProfile, liveControls)).toBeNull();
    expect(profileLivePatch(planProfile, liveControls)).toEqual({
      modelId: "claude-opus-5-5",
      thinkingOptionId: "max",
      modeId: "plan",
    });

    // Staged cross-provider switch overrides a finished or closed live chat cleanly.
    const stagedClosed = resolveChatControls({
      bot,
      agent: {
        provider: "antigravity",
        model: "gemini-4-neon",
        thinkingOptionId: "high",
        currentModeId: "auto",
        status: "closed",
      },
      providerEntry: opencode,
      stagedSwitch: {
        provider: "opencode",
        model: "opencode-go/deepseek-v4.1-flash",
        thinkingOptionId: "medium",
        modeId: "default",
      },
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(stagedClosed.providerId).toBe("opencode");
    expect(stagedClosed.modelId).toBe("opencode-go/deepseek-v4.1-flash");
    expect(stagedClosed.isStagedSwitch).toBe(true);
    expect(stagedClosed.canEdit).toBe(true);
    expect(stagedClosed.readOnlyReason).toBeNull();

    expect(
      stagedSwitchFromPatch(
        {
          provider: "opencode",
          model: "opencode-go/deepseek-v4.1-flash",
          thinkingOptionId: "medium",
          modeId: "default",
        },
        { thinkingOptionId: "low" },
        opencode.models!,
      ),
    ).toEqual({
      provider: "opencode",
      model: "opencode-go/deepseek-v4.1-flash",
      thinkingOptionId: "low",
      modeId: "default",
    });
  });

  it("resolves provider option controls and remembers per-bot preferences until bot settings update", () => {
    const controls: ProviderOptionControl[] = [
      { type: "toggle", key: "fast_mode", label: "Fast mode", defaultValue: false },
      {
        type: "select",
        key: "service_tier",
        label: "Tier",
        defaultValue: "standard",
        choices: [
          { value: "standard", label: "Standard" },
          { value: "priority", label: "Priority" },
        ],
      },
    ];
    const bot = makeBot({ provider: "antigravity", model: "gemini-4-neon" });
    const draft = resolveChatControls({
      bot,
      agent: null,
      providerEntry: entry,
      draftOverride: { options: { fast_mode: true } },
      draftControls: { controls, options: { fast_mode: false, service_tier: "standard" } },
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(draft.optionControls).toHaveLength(2);
    expect(draft.optionValues).toEqual({ fast_mode: true, service_tier: "standard" });

    let stored: string | null = null;
    const storage = {
      readItemSync: (key: string) => (key === COMPOSER_PREFS_KEY ? stored : null),
      writeItem: async (_key: string, value: string) => {
        stored = value;
      },
    };
    const botOld = makeBot({ id: "bot-pref", updatedAt: "2026-12-19T10:00:00.000Z" });
    writeRememberedBotSelection(storage, "local", "bot-pref", { provider: "opencode", model: "deepseek-v4", options: { fast_mode: true } }, Date.parse("2026-12-19T11:00:00.000Z"));
    expect(readRememberedBotSelection(storage, "local", botOld)).toEqual({
      provider: "opencode",
      model: "deepseek-v4",
      options: { fast_mode: true },
    });

    // Editing bot settings later supersedes the older remembered preference.
    const botEdited = makeBot({ id: "bot-pref", updatedAt: "2026-12-19T12:00:00.000Z" });
    expect(readRememberedBotSelection(storage, "local", botEdited)).toBeNull();
  });

  it("drops stale draft options on provider/profile switches while preserving same-provider options", () => {
    const withOptions = mergeDraftOverride(
      { provider: "antigravity", model: "gemini-4-neon", options: { fast_mode: true } },
      { model: "claude-opus-5-5" },
      "antigravity",
    );
    expect(withOptions).toEqual({
      provider: "antigravity",
      model: "claude-opus-5-5",
      options: { fast_mode: true },
    });

    const switchedProvider = mergeDraftOverride(
      withOptions,
      { provider: "opencode", model: "opencode-go/deepseek-v4.1-flash", thinkingOptionId: "medium", modeId: "default" },
      "antigravity",
    );
    expect(switchedProvider).toEqual({
      provider: "opencode",
      model: "opencode-go/deepseek-v4.1-flash",
      thinkingOptionId: "medium",
      modeId: "default",
    });

    const switchedProfileWithOptions = mergeDraftOverride(
      switchedProvider,
      { provider: "antigravity", model: "gemini-4-neon", options: { effort_tier: "priority" } },
      "antigravity",
    );
    expect(switchedProfileWithOptions.options).toEqual({ effort_tier: "priority" });
  });
});
