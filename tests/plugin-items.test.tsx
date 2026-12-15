import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRows, findRows, layoutStream, type StreamEntry } from "../client/chat/stream/model";
import { foreignPluginCard } from "../client/chat/stream/plugin-items";
import { PluginItemCard } from "../client/chat/stream/PluginItemCard";

vi.mock("@getpaseo/plugin/client/ui", () => ({
  Markdown: "Markdown",
  SettingsAction: "SettingsAction",
  SettingsCard: "SettingsCard",
  SettingsRow: "SettingsRow",
  SettingsSection: "SettingsSection",
}));
vi.mock("react-native", () => ({ View: "View", Text: "Text" }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let seq = 0;
function entry(item: StreamEntry["item"], options: { at?: number; turnId?: string } = {}): StreamEntry {
  const start = ++seq;
  return { provider: "claude", item, timestamp: new Date(options.at ?? 0).toISOString(), seqStart: start, seqEnd: start, ...(options.turnId ? { turnId: options.turnId } : {}) };
}

/** A Follow-up "Needs you" decision brief as paseo-follow-up 2.8 appends it. */
const brief = (overrides: Record<string, unknown> = {}) => ({
  id: "brief:t1",
  turnId: "t1",
  source: "agent",
  kind: "decision",
  ask: "Pick a storage layout for uploads",
  state: "open",
  context: "Both work; the second costs more.",
  decisions: [
    {
      id: "Q1",
      question: "Where should uploads live?",
      options: [
        { letter: "A", label: "One shared bucket", consequence: null },
        { letter: "B", label: "Per-tenant buckets", consequence: "More IAM work" },
      ],
      recommend: "B",
      chosen: null,
      words: null,
    },
  ],
  facts: [],
  links: [],
  moves: [],
  outcome: null,
  ...overrides,
});
const briefItem = (data: Record<string, unknown>, id = "brief:t1") => ({ type: "plugin", pluginId: "follow-up", id, kind: "brief", version: 1, data });

describe("foreignPluginCard", () => {
  it("summarizes a Follow-up brief: ask, context, decisions with the recommended option", () => {
    const card = foreignPluginCard(briefItem(brief()));
    expect(card).toMatchObject({ pluginId: "follow-up", itemKind: "brief", briefKind: "decision", state: "open", title: "Pick a storage layout for uploads", detail: "Both work; the second costs more." });
    expect(card!.decisions).toEqual([
      {
        question: "Where should uploads live?",
        options: [
          { letter: "A", label: "One shared bucket", recommended: false, chosen: false },
          { letter: "B", label: "Per-tenant buckets", recommended: true, chosen: false },
        ],
        words: null,
      },
    ]);
  });

  it("drops briefs of an unknown version or without an ask", () => {
    expect(foreignPluginCard({ ...briefItem(brief()), version: 2 })).toBeNull();
    expect(foreignPluginCard(briefItem(brief({ ask: "  " })))).toBeNull();
  });

  it("shows other plugins' items with a readable title and hides bookkeeping ones", () => {
    expect(foreignPluginCard({ type: "plugin", pluginId: "notes", kind: "note", version: 3, data: { title: "Saved to Notes", detail: "Meeting recap" } }))
      .toMatchObject({ pluginId: "notes", itemKind: "note", title: "Saved to Notes", detail: "Meeting recap", decisions: [] });
    expect(foreignPluginCard({ type: "plugin", pluginId: "tracker", kind: "cursor", version: 1, data: { offset: 42 } })).toBeNull();
    expect(foreignPluginCard({ type: "plugin", pluginId: "tracker", kind: "cursor", version: 1, data: "text" })).toBeNull();
  });
});

describe("plugin item rows", () => {
  it("keeps a Follow-up card in the bot chat instead of dropping it (#38)", () => {
    const rows = buildRows([
      entry({ type: "user_message", text: "Set up uploads" }, { turnId: "t1" }),
      entry({ type: "assistant_message", text: "Two options, see the card." }, { at: 5000, turnId: "t1" }),
      entry(briefItem(brief()), { at: 6000, turnId: "t1" }),
    ], false);
    expect(rows.map((row) => row.kind)).toEqual(["user", "assistant", "plugin-item"]);
    expect(rows[2]!.key).toBe("plugin:follow-up:brief:t1");
    // The card stands apart: the response's footer stays on the assistant reply.
    const layout = layoutStream(rows, false);
    expect(layout.items[1]!.footer).toMatchObject({ copy: "Two options, see the card." });
    expect(findRows(layout.items, "per-tenant")).toEqual([2]);
  });

  it("updates a re-appended card in place", () => {
    const rows = buildRows([
      entry(briefItem(brief()), { at: 1000 }),
      entry({ type: "assistant_message", text: "ok" }, { at: 2000 }),
      entry(briefItem(brief({ state: "answered", outcome: "You picked B · Per-tenant buckets" })), { at: 3000 }),
    ], false);
    expect(rows.map((row) => row.kind)).toEqual(["plugin-item", "assistant"]);
    expect(rows[0]).toMatchObject({ timestamp: 1000, card: { state: "answered", outcome: "You picked B · Per-tenant buckets" } });
  });
});

describe("PluginItemCard", () => {
  let root: ReactTestRenderer | undefined;
  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = undefined;
  });

  it("shows the ask and options and offers Paseo's chat view to answer", async () => {
    const open = vi.fn();
    await act(async () => { root = create(<PluginItemCard card={foreignPluginCard(briefItem(brief()))!} onOpenInPaseo={open} />); });
    expect(root!.root.findByType("SettingsSection" as never).props.title).toBe("Needs you · Decision");
    const markdown = root!.root.findAllByType("Markdown" as never).map((node) => node.props.children);
    expect(markdown).toEqual(["Pick a storage layout for uploads", "Both work; the second costs more."]);
    const row = root!.root.findByType("SettingsRow" as never);
    expect(row.props).toMatchObject({ label: "Where should uploads live?", hint: "A. One shared bucket\nB. Per-tenant buckets (recommended)" });
    const action = root!.root.findByType("SettingsAction" as never);
    expect(action.props).toMatchObject({ label: "Answer this card in Paseo's chat view", actionLabel: "Open in Paseo" });
    action.props.onPress();
    expect(open).toHaveBeenCalledOnce();
  });

  it("says the card is read-only when the app can't open Paseo's chat view", async () => {
    await act(async () => { root = create(<PluginItemCard card={foreignPluginCard({ type: "plugin", pluginId: "notes", kind: "note", version: 1, data: { title: "Saved" } })!} />); });
    expect(root!.root.findByType("SettingsSection" as never).props.title).toBe("From notes");
    expect(root!.root.findAllByType("SettingsAction" as never)).toHaveLength(0);
    expect(root!.root.findByType("SettingsRow" as never).props.label).toBe("Read-only here");
  });
});
