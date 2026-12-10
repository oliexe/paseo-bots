import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemorySection } from "../client/panel/KnowledgeSections";
import type { PanelProps } from "../client/panel/BotPanel";
import { makeBot } from "./helpers";

// MEMORY.md is over the 200-line budget, so with memory on only part of it is loaded.
const memoryList = vi.hoisted(() => ({
  folder: "/tmp/bot",
  files: [{ name: "MEMORY.md", bytes: 30_000, lines: 250, topic: false }],
  injectedLines: 200,
  injectedBytes: 23_000,
}));
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => vi.fn() }));
vi.mock("@getpaseo/plugin/client/ui", () => ({
  copyText: vi.fn(), Modal: "Modal", SettingsAction: "SettingsAction", SettingsCard: "SettingsCard", SettingsRow: "SettingsRow", SettingsSection: "SettingsSection", SettingsSwitch: "SettingsSwitch", useToast: () => ({ show: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: memoryList }), useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("react-native", () => ({ ActivityIndicator: "ActivityIndicator", View: "View" }));
vi.mock("../client/data", () => ({ useBotHost: () => ({ isLocal: true }) }));
vi.mock("../client/native", () => ({ confirmDialog: vi.fn(), errorText: String }));
vi.mock("../client/panel/LibraryPicker", () => ({ LibraryPicker: "LibraryPicker" }));
vi.mock("../client/panel/MemoryActivity", () => ({ ChangesSheet: "ChangesSheet", LogSheet: "LogSheet", useDailyLog: () => ({ isLoading: false, data: { days: [] } }), useMemoryJournal: () => ({ isLoading: false, data: { entries: [] } }) }));
vi.mock("../client/panel/controls", () => ({ Alert: "Alert", Button: "Button", CardNote: "CardNote", DrillRow: "DrillRow", FormTextArea: "FormTextArea", InputField: "InputField", SectionLink: "SectionLink", SectionMeta: "SectionMeta", SheetActions: "SheetActions", TextAreaField: "TextAreaField" }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReactTestRenderer | undefined;
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; });

async function memoryRow(memory: boolean) {
  const props = { colors: {}, bot: makeBot({ memory }), localHost: {}, onPatch: vi.fn() } as unknown as PanelProps;
  await act(async () => { root = create(<MemorySection {...props} />); });
  return root!.root.findByProps({ label: "MEMORY.md" }).props as { hint: string; error: string | null };
}

describe("Memory panel", () => {
  it("shows what goes into chats and the budget overflow while memory is on", async () => {
    const row = await memoryRow(true);
    expect(row.hint).toBe("200 of 200 lines · 23.0 of 24 KB loaded into every chat");
    expect(row.error).toBe("Over the budget, so the end is left out");
  });

  it("says MEMORY.md isn't loaded and drops the budget warning while memory is off", async () => {
    const row = await memoryRow(false);
    expect(row.hint).toBe("250 lines · 30.0 KB · not loaded into chats");
    expect(row.error).toBeNull();
  });
});
