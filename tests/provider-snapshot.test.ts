import { describe, expect, it, vi } from "vitest";
import { getSetup } from "../server/tools/setup";
import { providerInfo, readyProvider } from "../shared/changes";
import { resolveDefaultModel, type ChatApi } from "../shared/chat";
import { expandProviderSnapshotEntries } from "../shared/provider-snapshot";
import { fakeHost, makeBot } from "./helpers";

vi.mock("../server/composio", () => ({
  status: async () => ({ configured: false }),
  accounts: async () => ({ accounts: [] }),
}));

describe("expandProviderSnapshotEntries", () => {
  it("expands Paseo 0.22+ compactSnapshot entries, thinkingSet references, and fetchedAt", () => {
    const thinkingOptions = [
      { id: "low", label: "Low" },
      { id: "high", label: "High", isDefault: true },
    ];
    const snapshot = {
      entries: [],
      compactSnapshot: {
        entries: [
          {
            provider: "claude",
            enabled: true,
            status: "ready",
            label: "Claude",
            modes: [{ id: "default", label: "Default" }],
            defaultModeId: "default",
            models: [
              { id: "sonnet-4-6", label: "Claude Sonnet 4.6", isDefault: true, thinkingSet: 0 },
              { id: "haiku-4-5", label: "Claude Haiku 4.5" },
            ],
          },
          {
            provider: "codex",
            enabled: true,
            status: "loading",
            label: "Codex",
          },
          {
            provider: "gemini",
            enabled: false,
            status: "ready",
            models: [{ id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", thinkingSet: 1 }],
          },
        ],
        thinkingSets: [
          { options: thinkingOptions, defaultOptionId: "high" },
          { options: [{ id: "medium", label: "Medium" }] },
        ],
      },
      fetchedAt: {
        claude: "2026-12-23T05:00:00.000Z",
      },
    };

    const expanded = expandProviderSnapshotEntries(snapshot);

    expect(expanded).toEqual([
      {
        provider: "claude",
        enabled: true,
        status: "ready",
        label: "Claude",
        fetchedAt: "2026-12-23T05:00:00.000Z",
        modes: [{ id: "default", label: "Default" }],
        defaultModeId: "default",
        models: [
          {
            provider: "claude",
            id: "sonnet-4-6",
            label: "Claude Sonnet 4.6",
            isDefault: true,
            thinkingOptions,
            defaultThinkingOptionId: "high",
          },
          {
            provider: "claude",
            id: "haiku-4-5",
            label: "Claude Haiku 4.5",
          },
        ],
      },
      {
        provider: "codex",
        enabled: true,
        status: "loading",
        label: "Codex",
      },
      {
        provider: "gemini",
        enabled: false,
        status: "ready",
        models: [
          {
            provider: "gemini",
            id: "gemini-2.5-pro",
            label: "Gemini 2.5 Pro",
            thinkingOptions: [{ id: "medium", label: "Medium" }],
          },
        ],
      },
    ]);
    expect(expanded[0]!.models![0]).not.toHaveProperty("thinkingSet");
    expect(expanded[2]!.models![0]).not.toHaveProperty("defaultThinkingOptionId");
  });

  it("preserves legacy snapshots without compactSnapshot and merges fetchedAt if present", () => {
    const legacy = {
      entries: [
        {
          provider: "claude",
          enabled: true,
          status: "ready",
          fetchedAt: "2026-12-22T00:00:00.000Z",
          models: [
            {
              provider: "claude",
              id: "opus",
              label: "Claude Opus",
              isDefault: true,
              thinkingOptions: [{ id: "high", label: "High" }],
              defaultThinkingOptionId: "high",
            },
          ],
        },
        {
          provider: "codex",
          enabled: true,
          status: "ready",
          models: [{ provider: "codex", id: "gpt-5", label: "GPT-5" }],
        },
      ],
      fetchedAt: {
        codex: "2026-12-23T05:10:00.000Z",
      },
    };

    const expanded = expandProviderSnapshotEntries(legacy);

    expect(expanded[0]).toEqual(legacy.entries[0]);
    expect(expanded[1]).toEqual({
      ...legacy.entries[1],
      fetchedAt: "2026-12-23T05:10:00.000Z",
    });
  });

  it("degrades gracefully when thinkingSet index is out of range or snapshot is nullish", () => {
    expect(expandProviderSnapshotEntries(null)).toEqual([]);
    expect(expandProviderSnapshotEntries(undefined)).toEqual([]);

    const expanded = expandProviderSnapshotEntries({
      entries: [],
      compactSnapshot: {
        entries: [
          {
            provider: "deepseek-harness",
            enabled: true,
            status: "ready",
            models: [{ id: "deepseek-v4.1-flash", label: "DeepSeek Flash", thinkingSet: 99, defaultThinkingOptionId: "auto" }],
          },
        ],
        thinkingSets: [],
      },
    });

    expect(expanded).toEqual([
      {
        provider: "deepseek-harness",
        enabled: true,
        status: "ready",
        models: [
          {
            provider: "deepseek-harness",
            id: "deepseek-v4.1-flash",
            label: "DeepSeek Flash",
            defaultThinkingOptionId: "auto",
          },
        ],
      },
    ]);
  });

  it("feeds expanded compact entries cleanly into providerInfo and readyProvider", () => {
    const entries = expandProviderSnapshotEntries({
      entries: [],
      compactSnapshot: {
        entries: [
          {
            provider: "codex",
            enabled: true,
            status: "ready",
            models: [
              { id: "gpt", label: "GPT", isDefault: true, thinkingSet: 0 },
              { id: "old", label: "Old", isSelectable: false },
            ],
            modes: [{ id: "auto", label: "Auto" }],
            defaultModeId: "auto",
          },
          {
            provider: "gemini",
            enabled: false,
            status: "ready",
          },
        ],
        thinkingSets: [{ options: [{ id: "low", label: "Low" }, { id: "high", label: "High" }], defaultOptionId: "low" }],
      },
    });

    expect(providerInfo(entries)).toEqual([
      {
        id: "codex",
        models: [{ id: "gpt", label: "GPT", isDefault: true, thinking: ["low", "high"] }],
        modes: [{ id: "auto", label: "Auto" }],
        defaultModeId: "auto",
      },
    ]);
    expect(readyProvider(entries)).toBe("codex");
  });

  it("resolves default models in shared/chat.ts from both compact and legacy snapshots", async () => {
    const stubApi = (snapshot: Awaited<ReturnType<ChatApi["providers"]["snapshot"]>>): ChatApi => ({
      projects: { list: async () => ({ projects: [] }) },
      workspaces: {
        list: async () => ({ entries: [] }),
        ref: () => {
          throw new Error("unused");
        },
        open: async () => {
          throw new Error("unused");
        },
        create: async () => {
          throw new Error("unused");
        },
      },
      providers: { snapshot: async () => snapshot },
    });

    await expect(
      resolveDefaultModel(
        stubApi({
          entries: [],
          compactSnapshot: {
            entries: [
              {
                provider: "deepseek-harness",
                models: [
                  { id: "deepseek-v4.1-flash", label: "DeepSeek Flash", isDefault: true, thinkingSet: 0 },
                  { id: "deepseek-v4.1-pro", label: "DeepSeek Pro" },
                ],
              },
            ],
            thinkingSets: [{ options: [{ id: "high", label: "High" }], defaultOptionId: "high" }],
          },
          fetchedAt: { "deepseek-harness": "2026-12-23T05:00:00.000Z" },
        }),
        "deepseek-harness",
      ),
    ).resolves.toBe("deepseek-v4.1-flash");

    await expect(
      resolveDefaultModel(
        stubApi({
          entries: [{ provider: "claude", models: [{ id: "haiku", isDefault: true }] }],
        }),
        "claude",
      ),
    ).resolves.toBe("haiku");
  });

  it("exposes compactSnapshot providers and thinking options through get_setup", async () => {
    const bot = makeBot({ id: "chief", name: "Chief", provider: "claude", model: null });
    const host = fakeHost([bot]);
    host.attach({
      providers: {
        snapshot: async () => ({
          entries: [],
          compactSnapshot: {
            entries: [
              {
                provider: "claude",
                enabled: true,
                status: "ready",
                models: [{ id: "sonnet-4-6", label: "Claude Sonnet 4.6", isDefault: true, thinkingSet: 0 }],
                modes: [{ id: "default", label: "Default" }],
                defaultModeId: "default",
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
            ],
          },
          fetchedAt: { claude: "2026-12-23T05:00:00.000Z" },
        }),
      },
    } as never);

    const overview = await getSetup.run({}, { bot, agentId: "agent-1", host, relay: {} as never });
    expect(overview).toContain("claude: models sonnet-4-6 (default) [thinking: low, high]; modes default (default)");
  });
});
