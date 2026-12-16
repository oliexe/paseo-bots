import { describe, expect, it } from "vitest";
import {
  applyDraftOverrideToBot,
  draftOverrideFromPatch,
  modeIconName,
  modelSelectionPatch,
  nextCycleId,
  resolveChatControls,
  resolveComposerControlShortcut,
  type ProviderCatalogEntry,
} from "../client/chat/composer/controls-logic";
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

    const closedActive = resolveChatControls({
      bot,
      agent: { provider: "antigravity", model: "gemini-4-neon", currentModeId: "auto", status: "closed" },
      providerEntry: entry,
      isLocal: true,
      fallbackModelLabel: "Default",
    });
    expect(closedActive.canEdit).toBe(false);
    expect(closedActive.readOnlyReason).toBe("closed");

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

    expect(modeIconName("plan")).toBe("ShieldEllipsis");
    expect(modeIconName("full-access")).toBe("ShieldAlert");
    expect(modeIconName("auto")).toBe("ShieldCheck");
    expect(modeIconName("default")).toBe("Shield");

    expect(resolveComposerControlShortcut({ key: "/", metaKey: true })).toBe("model");
    expect(resolveComposerControlShortcut({ key: "?", ctrlKey: true, shiftKey: true, code: "Slash" })).toBe("effort");
    expect(resolveComposerControlShortcut({ key: "Tab", shiftKey: true })).toBeNull();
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
});
