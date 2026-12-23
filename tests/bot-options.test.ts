import { describe, expect, it } from "vitest";
import { BotSchema, buildAgentConfig, EMPTY_LIBRARY } from "../shared/bot";
import { applyChanges, ChangesSchema, type ApplyContext, type ProviderInfo } from "../shared/changes";
import { applyDraftOverrideToBot, resolveChatControls, type ProviderOptionControl } from "../client/chat/composer/controls-logic";
import { makeBot, NOW } from "./helpers";

// Per-bot provider options such as Fast mode (#112).
describe("bot provider options", () => {
  it("defaults to none for bots saved before the field existed", () => {
    const { options: _options, ...saved } = makeBot();
    expect(BotSchema.parse(saved).options).toEqual({});
  });

  it("starts every chat with the bot's options, with a draft's choice winning key by key", () => {
    const bot = makeBot({ options: { fast_mode: true, service_tier: "flex" } });
    expect(buildAgentConfig(bot, EMPTY_LIBRARY, "opus", "").options).toEqual({ fast_mode: true, service_tier: "flex" });
    expect(buildAgentConfig(bot, EMPTY_LIBRARY, "opus", "", {}, { fast_mode: false }).options).toEqual({ fast_mode: false, service_tier: "flex" });
    expect(buildAgentConfig(makeBot(), EMPTY_LIBRARY, "opus", "")).not.toHaveProperty("options");
  });

  it("drops the bot's options when a draft switches to another provider", () => {
    const bot = makeBot({ provider: "claude", options: { fast_mode: true } });
    expect(applyDraftOverrideToBot(bot, { provider: "codex" }).options).toEqual({});
    expect(applyDraftOverrideToBot(bot, { provider: "claude", model: "haiku" }).options).toEqual({ fast_mode: true });
    expect(applyDraftOverrideToBot(bot, { model: "haiku" }).options).toEqual({ fast_mode: true });
  });

  it("shows the bot's options on a new chat's composer, under a draft's own choice", () => {
    const controls: ProviderOptionControl[] = [{ type: "toggle", key: "fast_mode", label: "Fast", defaultValue: false }];
    const base = { providerEntry: null, isLocal: true, fallbackModelLabel: "Default", draftControls: { controls, options: { fast_mode: false } } };
    const bot = makeBot({ options: { fast_mode: true } });
    expect(resolveChatControls({ ...base, bot }).optionValues).toEqual({ fast_mode: true });
    expect(resolveChatControls({ ...base, bot, draftOverride: { options: { fast_mode: false } } }).optionValues).toEqual({ fast_mode: false });
    expect(resolveChatControls({ ...base, bot, draftOverride: { provider: "codex" } }).optionValues).toEqual({ fast_mode: false });
  });

  it("clears them when the setup tool moves the bot to another provider", () => {
    const providers: ProviderInfo[] = [
      { id: "claude", models: [{ id: "opus", label: "Opus", isDefault: true, thinking: [] }], modes: [], defaultModeId: null },
      { id: "codex", models: [{ id: "gpt", label: "GPT", isDefault: true, thinking: [] }], modes: [], defaultModeId: null },
    ];
    const context: ApplyContext = { now: NOW, provider: "claude", providers };
    const values = { bots: [makeBot({ id: "a", name: "A", options: { fast_mode: true } })], history: [] };
    const renamed = applyChanges(values, ChangesSchema.parse([{ type: "update_bot", bot: "A", title: "Helper" }]), context);
    expect(renamed.bots[0]!.options).toEqual({ fast_mode: true });
    const moved = applyChanges(values, ChangesSchema.parse([{ type: "update_bot", bot: "A", provider: "codex" }]), context);
    expect(moved.bots[0]!.options).toEqual({});
  });
});
