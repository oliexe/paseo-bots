/**
 * Expands Paseo 0.22+ wire-format provider snapshots (`compactSnapshot` + `fetchedAt`)
 * into regular snapshot entries while staying compatible with legacy snapshots that
 * populate `entries` directly.
 *
 * Kept self-contained (no `@getpaseo/protocol` import) because Paseo bundles plugins
 * without their devDependencies.
 */

export interface SnapshotThinkingOption {
  id: string;
  label: string;
  description?: string;
  isDefault?: boolean;
  metadata?: Record<string, unknown>;
}

export interface SnapshotThinkingSet {
  options: readonly SnapshotThinkingOption[];
  defaultOptionId?: string;
}

export interface CompactSnapshotModel {
  id: string;
  label?: string;
  isDefault?: boolean;
  isSelectable?: boolean;
  thinkingSet?: number;
  thinkingOptions?: readonly SnapshotThinkingOption[];
  defaultThinkingOptionId?: string;
}

export interface SnapshotEntryLike {
  provider: string;
  fetchedAt?: string;
  models?: readonly CompactSnapshotModel[];
}

export interface CompactProviderSnapshotLike<TCompactEntry extends SnapshotEntryLike = SnapshotEntryLike> {
  entries: readonly TCompactEntry[];
  thinkingSets?: readonly SnapshotThinkingSet[];
}

export interface ProviderSnapshotLike<
  TEntry extends SnapshotEntryLike = SnapshotEntryLike,
  TCompactEntry extends SnapshotEntryLike = SnapshotEntryLike,
> {
  entries: readonly TEntry[];
  compactSnapshot?: CompactProviderSnapshotLike<TCompactEntry> | null;
  fetchedAt?: Readonly<Record<string, string>> | null;
}

export interface ExpandedSnapshotModel extends Omit<CompactSnapshotModel, "thinkingSet"> {
  provider: string;
}

type ExpandedCompactModel<TModel> = Omit<TModel, "thinkingSet"> & {
  provider: string;
  thinkingOptions?: SnapshotThinkingOption[];
  defaultThinkingOptionId?: string;
};

type ExpandedCompactEntry<TEntry extends SnapshotEntryLike> = TEntry extends SnapshotEntryLike
  ? Omit<TEntry, "models" | "fetchedAt"> & {
      fetchedAt?: string;
      models?: [NonNullable<TEntry["models"]>] extends [never]
        ? undefined
        : NonNullable<TEntry["models"]> extends readonly (infer TModel)[]
          ? ExpandedCompactModel<TModel>[]
          : undefined;
    }
  : never;

function expandModel(
  provider: string,
  model: CompactSnapshotModel,
  thinkingSets: readonly SnapshotThinkingSet[],
): ExpandedSnapshotModel {
  const { thinkingSet: thinkingSetIndex, ...rest } = model;
  const hasProvider = typeof (rest as { provider?: unknown }).provider === "string";
  const base: ExpandedSnapshotModel = hasProvider ? { ...(rest as ExpandedSnapshotModel) } : { provider, ...rest };
  if (thinkingSetIndex === undefined) return base;
  const thinkingSet = thinkingSets[thinkingSetIndex];
  if (!thinkingSet) return base;
  return {
    ...base,
    thinkingOptions: thinkingSet.options,
    ...(thinkingSet.defaultOptionId !== undefined ? { defaultThinkingOptionId: thinkingSet.defaultOptionId } : {}),
  };
}

function expandCompactEntries(compact: CompactProviderSnapshotLike): SnapshotEntryLike[] {
  const thinkingSets = compact.thinkingSets ?? [];
  return compact.entries.map((entry) => {
    const { models, ...rest } = entry;
    if (models === undefined) return rest;
    return {
      ...rest,
      models: models.map((model) => expandModel(rest.provider, model, thinkingSets)),
    };
  });
}

/**
 * Returns expanded provider snapshot entries from either a Paseo 0.22+ wire snapshot
 * (`compactSnapshot` + `fetchedAt`) or a legacy snapshot (`entries`).
 */
export function expandProviderSnapshotEntries<
  TEntry extends SnapshotEntryLike,
  TCompact extends SnapshotEntryLike = TEntry,
>(
  snapshot: ProviderSnapshotLike<TEntry, TCompact> | null | undefined,
): [TEntry] extends [never] ? ExpandedCompactEntry<TCompact>[] : TEntry[] {
  type Result = [TEntry] extends [never] ? ExpandedCompactEntry<TCompact>[] : TEntry[];
  if (!snapshot) return [] as Result;

  const decoded: readonly SnapshotEntryLike[] = snapshot.compactSnapshot
    ? expandCompactEntries(snapshot.compactSnapshot)
    : snapshot.entries;

  const fetchedAt = snapshot.fetchedAt;
  if (!fetchedAt) return [...decoded] as Result;

  return decoded.map((entry) => {
    const timestamp = Object.hasOwn(fetchedAt, entry.provider) ? fetchedAt[entry.provider] : undefined;
    return timestamp ? { ...entry, fetchedAt: timestamp } : entry;
  }) as Result;
}
