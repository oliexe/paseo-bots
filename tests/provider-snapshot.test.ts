import { describe, expect, it } from "vitest";
import { resolveDefaultModel, type ChatApi } from "../shared/chat";
import { expandProviderSnapshotEntries } from "../shared/provider-snapshot";

describe("expandProviderSnapshotEntries", () => {
  it("returns expanded entries unchanged when compactSnapshot is absent", () => {
    const entries = [
      {
        provider: "claude",
        enabled: true,
        models: [{ id: "sonnet", provider: "claude", label: "Sonnet", isDefault: true }],
      },
    ];
    expect(expandProviderSnapshotEntries({ entries })).toEqual(entries);
  });

  it("expands Paseo 0.22+ wire compactSnapshot entries and shared thinkingSets", () => {
    const snapshot = {
      entries: [],
      compactSnapshot: {
        entries: [
          {
            provider: "antigravity",
            enabled: true,
            label: "Antigravity",
            models: [
              { id: "gemini-helium", label: "Gemini Helium", isDefault: true, thinkingSet: 0 },
              { id: "gemini-neon", label: "Gemini Neon", thinkingSet: 1 },
            ],
          },
          {
            provider: "disabled-provider",
            enabled: false,
            models: [{ id: "old-model", label: "Old Model" }],
          },
        ],
        thinkingSets: [
          {
            options: [
              { id: "low", label: "Low" },
              { id: "high", label: "High" },
            ],
            defaultOptionId: "high",
          },
          {
            options: [{ id: "medium", label: "Medium" }],
          },
        ],
      },
      fetchedAt: {
        antigravity: "2026-12-22T14:00:00.000Z",
      },
    };
    const result = expandProviderSnapshotEntries(snapshot);

    expect(result).toEqual([
      {
        provider: "antigravity",
        enabled: true,
        label: "Antigravity",
        fetchedAt: "2026-12-22T14:00:00.000Z",
        models: [
          {
            provider: "antigravity",
            id: "gemini-helium",
            label: "Gemini Helium",
            isDefault: true,
            thinkingOptions: [
              { id: "low", label: "Low" },
              { id: "high", label: "High" },
            ],
            defaultThinkingOptionId: "high",
          },
          {
            provider: "antigravity",
            id: "gemini-neon",
            label: "Gemini Neon",
            thinkingOptions: [{ id: "medium", label: "Medium" }],
          },
        ],
      },
      {
        provider: "disabled-provider",
        enabled: false,
        models: [{ provider: "disabled-provider", id: "old-model", label: "Old Model" }],
      },
    ]);
  });

  it("handles missing thinkingSet references without throwing", () => {
    const snapshot = {
      entries: [],
      compactSnapshot: {
        entries: [
          {
            provider: "codex",
            enabled: true,
            models: [{ id: "gpt-5", label: "GPT-5", thinkingSet: 99 }],
          },
        ],
        thinkingSets: [],
      },
    };
    const result = expandProviderSnapshotEntries(snapshot);

    expect(result).toEqual([
      {
        provider: "codex",
        enabled: true,
        models: [{ provider: "codex", id: "gpt-5", label: "GPT-5" }],
      },
    ]);
  });

  it("preserves entries without a models field", () => {
    const snapshot = {
      entries: [],
      compactSnapshot: {
        entries: [{ provider: "claude", enabled: true }],
        thinkingSets: [],
      },
    };
    const result = expandProviderSnapshotEntries(snapshot);

    expect(result).toEqual([{ provider: "claude", enabled: true }]);
  });
});

describe("resolveDefaultModel", () => {
  it("resolves default model from a compactSnapshot wire payload", async () => {
    const api = {
      providers: {
        snapshot: async () => ({
          entries: [],
          compactSnapshot: {
            entries: [
              {
                provider: "antigravity",
                enabled: true,
                models: [
                  { id: "model-a", label: "Model A" },
                  { id: "model-b", label: "Model B", isDefault: true, thinkingSet: 0 },
                ],
              },
            ],
            thinkingSets: [{ options: [{ id: "high", label: "High" }], defaultOptionId: "high" }],
          },
        }),
      },
    } as unknown as ChatApi;

    await expect(resolveDefaultModel(api, "antigravity")).resolves.toBe("model-b");
  });
});
