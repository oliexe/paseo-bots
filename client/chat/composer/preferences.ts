import type { DraftStorage } from "../../device-store";
import type { ChatControlOverride } from "./controls-logic";

export const COMPOSER_PREFS_KEY = "@paseo-bots:composer-prefs";
const MAX_ENTRIES = 100;

export interface RememberedBotSelection extends ChatControlOverride {
  savedAt: number;
}

export type ComposerPrefsMap = Record<string, RememberedBotSelection>;

export function composerPrefKey(hostKey: string, botId: string): string {
  return `${hostKey}:${botId}`;
}

/** Parses persisted per-bot composer selection preferences safely. */
export function parseComposerPrefs(raw: string | null): ComposerPrefsMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: ComposerPrefsMap = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const entry = value as Record<string, unknown>;
      const savedAt = typeof entry.savedAt === "number" && Number.isFinite(entry.savedAt) ? entry.savedAt : 0;
      if (savedAt <= 0) continue;
      out[key] = {
        ...(typeof entry.provider === "string" && entry.provider ? { provider: entry.provider } : {}),
        ...(entry.model === null || typeof entry.model === "string" ? { model: entry.model } : {}),
        ...(entry.thinkingOptionId === null || typeof entry.thinkingOptionId === "string"
          ? { thinkingOptionId: entry.thinkingOptionId }
          : {}),
        ...(entry.modeId === null || typeof entry.modeId === "string" ? { modeId: entry.modeId } : {}),
        ...(entry.options && typeof entry.options === "object" && !Array.isArray(entry.options)
          ? { options: entry.options as Record<string, unknown> }
          : {}),
        savedAt,
      };
    }
    return out;
  } catch {
    return {};
  }
}

/** Returns the remembered draft override unless the bot's own settings were edited more recently. */
export function readRememberedBotSelection(
  storage: Pick<DraftStorage, "readItemSync">,
  hostKey: string,
  bot: { id: string; updatedAt?: string },
): ChatControlOverride | null {
  const map = parseComposerPrefs(storage.readItemSync(COMPOSER_PREFS_KEY));
  const entry = map[composerPrefKey(hostKey, bot.id)];
  if (!entry) return null;
  const botUpdatedAt = bot.updatedAt ? Date.parse(bot.updatedAt) : NaN;
  if (Number.isFinite(botUpdatedAt) && entry.savedAt < botUpdatedAt) return null;
  const { savedAt: _savedAt, ...override } = entry;
  return override;
}

/** Saves the latest user-chosen composer selection for a bot cleanly, bounded to MAX_ENTRIES. */
export function writeRememberedBotSelection(
  storage: Pick<DraftStorage, "readItemSync" | "writeItem" | "reportError">,
  hostKey: string,
  botId: string,
  override: ChatControlOverride,
  now = Date.now(),
): void {
  const map = parseComposerPrefs(storage.readItemSync(COMPOSER_PREFS_KEY));
  const key = composerPrefKey(hostKey, botId);
  const next: ComposerPrefsMap = {
    ...map,
    [key]: { ...override, savedAt: now },
  };
  const entries = Object.entries(next).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, MAX_ENTRIES);
  void storage.writeItem(COMPOSER_PREFS_KEY, JSON.stringify(Object.fromEntries(entries))).catch((error: unknown) => {
    storage.reportError?.(error);
  });
}
