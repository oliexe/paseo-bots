// Timeline items other plugins append (type "plugin"). Paseo draws them with the
// owning plugin's timeline renderer, which a plugin can't reach from its own
// views, so Bots shows a read-only summary instead of dropping them (#38).
// Pure and React-free, so it's unit tested.

/** Follow-up's "Needs you" card (paseo-follow-up shared/brief.ts: BRIEF_KIND, BRIEF_VERSION). */
const FOLLOW_UP_PLUGIN = "follow-up";
const BRIEF_KIND = "brief";
const BRIEF_VERSION = 1;

const TITLE_CHARS = 300;
const DETAIL_CHARS = 1200;
const MAX_DECISIONS = 6;
const MAX_OPTIONS = 8;

export interface PluginItemDecision {
  question: string;
  options: { letter: string; label: string; recommended: boolean; chosen: boolean }[];
  /** The developer's own answer, when they picked "something else". */
  words: string | null;
}

export interface PluginItemCard {
  pluginId: string;
  /** The item's kind as the plugin names it ("brief", …). */
  itemKind: string;
  /** For Follow-up briefs: decision, action, review, permission, done, … */
  briefKind: string | null;
  /** For Follow-up briefs: open, answered, signed or superseded. */
  state: string | null;
  title: string;
  detail: string | null;
  decisions: PluginItemDecision[];
  /** How an answered card collapsed ("You picked A · …"). */
  outcome: string | null;
}

type Data = Record<string, unknown>;

const isObject = (value: unknown): value is Data => typeof value === "object" && value !== null && !Array.isArray(value);

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > max ? `${trimmed.slice(0, max).trimEnd()}…` : trimmed;
}

function firstText(data: Data, keys: readonly string[], max: number): string | null {
  for (const key of keys) {
    const found = text(data[key], max);
    if (found) return found;
  }
  return null;
}

function briefDecisions(value: unknown): PluginItemDecision[] {
  if (!Array.isArray(value)) return [];
  const decisions: PluginItemDecision[] = [];
  for (const raw of value.slice(0, MAX_DECISIONS)) {
    if (!isObject(raw)) continue;
    const question = text(raw.question, TITLE_CHARS);
    if (!question) continue;
    const recommend = typeof raw.recommend === "string" ? raw.recommend : null;
    const chosen = typeof raw.chosen === "string" ? raw.chosen : null;
    const options = (Array.isArray(raw.options) ? raw.options : []).slice(0, MAX_OPTIONS).flatMap((option) => {
      if (!isObject(option)) return [];
      const label = text(option.label, TITLE_CHARS);
      if (!label) return [];
      const letter = typeof option.letter === "string" ? option.letter : "";
      return [{ letter, label, recommended: !!letter && letter === recommend, chosen: !!letter && letter === chosen }];
    });
    decisions.push({ question, options, words: text(raw.words, DETAIL_CHARS) });
  }
  return decisions;
}

function followUpBrief(data: Data): PluginItemCard | null {
  const title = text(data.ask, TITLE_CHARS);
  if (!title) return null;
  return {
    pluginId: FOLLOW_UP_PLUGIN,
    itemKind: BRIEF_KIND,
    briefKind: typeof data.kind === "string" ? data.kind : null,
    state: typeof data.state === "string" ? data.state : null,
    title,
    detail: text(data.context, DETAIL_CHARS),
    decisions: briefDecisions(data.decisions),
    outcome: text(data.outcome, TITLE_CHARS),
  };
}

/**
 * A summary of another plugin's timeline item, or null when there's nothing a person
 * could read in it (bookkeeping items stay hidden, as they would in Paseo without a renderer).
 */
export function foreignPluginCard(item: Readonly<Record<string, unknown>>): PluginItemCard | null {
  const pluginId = typeof item.pluginId === "string" ? item.pluginId : "";
  const itemKind = typeof item.kind === "string" ? item.kind : "";
  if (!pluginId || !itemKind || !isObject(item.data)) return null;
  const data = item.data;
  if (pluginId === FOLLOW_UP_PLUGIN && itemKind === BRIEF_KIND) {
    return item.version === BRIEF_VERSION ? followUpBrief(data) : null;
  }
  const title = firstText(data, ["title", "ask", "headline", "summary", "message", "text"], TITLE_CHARS);
  if (!title) return null;
  const detail = firstText(data, ["detail", "description", "body", "context"], DETAIL_CHARS);
  return { pluginId, itemKind, briefKind: null, state: null, title, detail: detail === title ? null : detail, decisions: [], outcome: null };
}

/** What find-in-chat matches in a plugin card. */
export function pluginItemSearchText(card: PluginItemCard): string {
  return [card.title, card.detail ?? "", card.outcome ?? "", ...card.decisions.flatMap((decision) => [decision.question, ...decision.options.map((option) => option.label)])].join("\n");
}
