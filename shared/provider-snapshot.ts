type SnapshotThinkingSet = {
  options: readonly unknown[];
  defaultOptionId?: string;
};

type SnapshotCompactModel = {
  id: string;
  label?: string;
  thinkingSet?: number;
  defaultThinkingOptionId?: string;
};

type SnapshotCompactEntry = {
  provider: string;
  models?: readonly SnapshotCompactModel[];
  fetchedAt?: string;
};

export interface ProviderSnapshotPayload<TEntry extends { provider: string }> {
  entries: readonly TEntry[];
  compactSnapshot?: {
    entries: readonly SnapshotCompactEntry[];
    thinkingSets: readonly SnapshotThinkingSet[];
  };
  fetchedAt?: Readonly<Record<string, string>>;
}

/**
 * Returns expanded provider snapshot entries from either an expanded snapshot (`entries`)
 * or Paseo 0.22+ wire snapshot (`compactSnapshot` + `thinkingSets`).
 *
 * Kept self-contained because plugins cannot import `@getpaseo/protocol` directly.
 */
export function expandProviderSnapshotEntries<TEntry extends { provider: string }>(
  snapshot: ProviderSnapshotPayload<TEntry>,
): TEntry[] {
  const compact = snapshot.compactSnapshot;
  const decoded = compact
    ? compact.entries.map((entry) => {
        const { models, ...entryFields } = entry;
        const expanded =
          models === undefined
            ? entryFields
            : {
                ...entryFields,
                models: models.map((model) => {
                  const { thinkingSet: index, ...modelFields } = model;
                  const set = index === undefined ? undefined : compact.thinkingSets[index];
                  if (!set) return { provider: entry.provider, ...modelFields };
                  return {
                    provider: entry.provider,
                    ...modelFields,
                    thinkingOptions: set.options,
                    ...(set.defaultOptionId !== undefined ? { defaultThinkingOptionId: set.defaultOptionId } : {}),
                  };
                }),
              };
        return expanded as unknown as TEntry;
      })
    : [...snapshot.entries];

  const freshness = snapshot.fetchedAt;
  if (!freshness) return decoded;
  return decoded.map((entry) => {
    const fetchedAt = freshness[entry.provider];
    return fetchedAt ? { ...entry, fetchedAt } : entry;
  });
}
