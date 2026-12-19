import type { PluginTheme } from "@getpaseo/plugin";
import * as pluginUi from "@getpaseo/plugin/client/ui";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";
import { errorText, nativeTokens, useHover, withAlpha } from "../../native";
import { ui } from "../../typography";
import {
  formatPickerProfileSummary,
  profileMatchesControls,
  type PickerAgentProfile,
  type ProviderCatalogEntry,
  type ProviderModelOption,
  type ResolvedChatControls,
} from "./controls-logic";

type Colors = PluginTheme["colors"];
type ProviderIconComponent = ComponentType<{ provider: string; hostId?: string; size?: number; color?: string }>;

const HostProviderIcon = (() => {
  try {
    return (pluginUi as { ProviderIcon?: ProviderIconComponent }).ProviderIcon;
  } catch {
    return undefined;
  }
})();

const PROFILES_TAB = "__profiles__";
const isWeb = Platform.OS === "web";

export function ProviderGlyph({
  providerId,
  hostId,
  size,
  color,
}: {
  providerId: string;
  hostId?: string;
  size: number;
  color: string;
}) {
  if (HostProviderIcon && providerId) {
    return <HostProviderIcon provider={providerId} {...(hostId ? { hostId } : {})} size={size} color={color} />;
  }
  return <Icon name="Sparkles" size={size} color={color} />;
}

export interface PickerRefreshResult {
  providers?: readonly ProviderCatalogEntry[];
  profiles?: readonly PickerAgentProfile[];
}

export interface ModelProfilePickerProps {
  colors: Colors;
  hostId?: string;
  compact: boolean;
  controls: ResolvedChatControls;
  /** The underlying live chat provider before any staged switch (`agent?.provider ?? controls.providerId`). */
  baseProviderId?: string;
  /** Whether the underlying provider can be edited in-place (false when a chat is closed). */
  canConfigureBaseProvider?: boolean;
  providers: readonly ProviderCatalogEntry[];
  profiles: readonly PickerAgentProfile[];
  /** True on drafts or local chats supporting `providerSwitching`. */
  canSwitchProvider: boolean;
  onRefreshProviders?(): Promise<PickerRefreshResult | void>;
  onOpenProfileEditor?(profile: PickerAgentProfile | null): void;
  onSelectModel(providerId: string, modelId: string): void;
  onSelectProfile(profile: PickerAgentProfile): void;
  onClose(): void;
}

function selectableModels(entry: ProviderCatalogEntry | undefined): ProviderModelOption[] {
  return (entry?.models ?? []).filter((model) => model.isSelectable !== false);
}

function matchesSearch(terms: readonly (string | null | undefined)[], query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return terms.some((term) => term?.toLowerCase().includes(needle));
}

/**
 * Paseo-style two-pane (desktop) / tabbed (compact) picker for Agent Profiles, enabled Providers,
 * and searchable models across providers.
 */
export function ModelProfilePicker({
  colors,
  hostId,
  compact,
  controls,
  baseProviderId = controls.providerId,
  canConfigureBaseProvider = controls.canEdit,
  providers,
  profiles,
  canSwitchProvider,
  onRefreshProviders,
  onOpenProfileEditor,
  onSelectModel,
  onSelectProfile,
  onClose,
}: ModelProfilePickerProps) {
  const t = useStrings(chatStrings);
  const toast = useToast();
  const tokens = nativeTokens(colors);
  const listScrollRef = useRef<ScrollView>(null);
  const listViewportHeight = useRef(0);
  const listScrollY = useRef(0);
  const rowLayouts = useRef(new Map<string, { y: number; height: number }>());
  const scrollKeyboardTarget = useRef(false);
  const [refreshedProviders, setRefreshedProviders] = useState<readonly ProviderCatalogEntry[] | null>(null);
  const [refreshedProfiles, setRefreshedProfiles] = useState<readonly PickerAgentProfile[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const effectiveProviders = refreshedProviders ?? providers;
  const effectiveProfiles = refreshedProfiles ?? profiles;

  const providerTabs = useMemo<ProviderCatalogEntry[]>(() => {
    if (effectiveProviders.some((entry) => entry.provider === controls.providerId)) return [...effectiveProviders];
    if (!controls.providerId) return [...effectiveProviders];
    return [
      { provider: controls.providerId, label: controls.providerId, models: controls.models },
      ...effectiveProviders,
    ];
  }, [effectiveProviders, controls.providerId, controls.models]);

  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<string>(() =>
    providerTabs.some((entry) => entry.provider === controls.providerId) ? controls.providerId : PROFILES_TAB,
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length > 0;
  const activeProviderEntry = providerTabs.find((entry) => entry.provider === activeTab);
  const currentProviderLabel =
    providerTabs.find((entry) => entry.provider === controls.providerId)?.label ?? controls.providerId;

  const filteredProfiles = useMemo(
    () =>
      searching
        ? effectiveProfiles.filter((profile) => {
            const entry = providerTabs.find((candidate) => candidate.provider === profile.provider);
            const summary = formatPickerProfileSummary(profile, providerTabs, t("composer.controls.defaultModel"));
            return matchesSearch([profile.name, profile.provider, entry?.label, profile.model, summary], trimmedQuery);
          })
        : effectiveProfiles,
    [effectiveProfiles, providerTabs, searching, t, trimmedQuery],
  );

  const filteredProviderModels = useMemo(() => {
    if (!searching) {
      return activeProviderEntry
        ? selectableModels(activeProviderEntry).map((model) => ({ entry: activeProviderEntry, model }))
        : [];
    }
    const matches: { entry: ProviderCatalogEntry; model: ProviderModelOption }[] = [];
    for (const entry of providerTabs) {
      for (const model of selectableModels(entry)) {
        if (matchesSearch([model.label, model.id, entry.label, entry.provider], trimmedQuery)) {
          matches.push({ entry, model });
        }
      }
    }
    return matches;
  }, [activeProviderEntry, providerTabs, searching, trimmedQuery]);

  const canSelectForProvider = (providerId: string): boolean => {
    if (providerId === baseProviderId) return canConfigureBaseProvider || Boolean(controls.isStagedSwitch);
    return canSwitchProvider;
  };

  const pickModel = (providerId: string, modelId: string) => {
    if (!canSelectForProvider(providerId)) return;
    onSelectModel(providerId, modelId);
    onClose();
  };

  const pickProfile = (profile: PickerAgentProfile) => {
    if (!canSelectForProvider(profile.provider)) return;
    onSelectProfile(profile);
    onClose();
  };

  const refresh = async () => {
    if (!onRefreshProviders || refreshing) return;
    setRefreshing(true);
    try {
      const next = await onRefreshProviders();
      if (next?.providers) setRefreshedProviders(next.providers);
      if (next?.profiles) setRefreshedProfiles(next.profiles);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setRefreshing(false);
    }
  };

  const navigableItems = useMemo(() => {
    const items: { key: string; selected: boolean; onActivate(): void }[] = [];
    if (searching) {
      for (const profile of filteredProfiles) {
        if (!canSelectForProvider(profile.provider)) continue;
        items.push({
          key: `profile:${profile.id}`,
          selected: profileMatchesControls(profile, controls, providerTabs),
          onActivate: () => pickProfile(profile),
        });
      }
      for (const { entry, model } of filteredProviderModels) {
        if (!canSelectForProvider(entry.provider)) continue;
        items.push({
          key: `model:${entry.provider}:${model.id}`,
          selected: entry.provider === controls.providerId && model.id === controls.modelId,
          onActivate: () => pickModel(entry.provider, model.id),
        });
      }
      return items;
    }
    if (activeTab === PROFILES_TAB) {
      for (const profile of filteredProfiles) {
        if (!canSelectForProvider(profile.provider)) continue;
        items.push({
          key: `profile:${profile.id}`,
          selected: profileMatchesControls(profile, controls, providerTabs),
          onActivate: () => pickProfile(profile),
        });
      }
      return items;
    }
    for (const { entry, model } of filteredProviderModels) {
      if (!canSelectForProvider(entry.provider)) continue;
      items.push({
        key: `model:${entry.provider}:${model.id}`,
        selected: entry.provider === controls.providerId && model.id === controls.modelId,
        onActivate: () => pickModel(entry.provider, model.id),
      });
    }
    return items;
  }, [searching, activeTab, filteredProfiles, filteredProviderModels, controls, providerTabs, baseProviderId, canConfigureBaseProvider, canSwitchProvider]);

  const resolvedActiveKey = useMemo(() => {
    if (activeKey && navigableItems.some((item) => item.key === activeKey)) return activeKey;
    if (searching) return navigableItems[0]?.key ?? null;
    return navigableItems.find((item) => item.selected)?.key ?? navigableItems[0]?.key ?? null;
  }, [activeKey, navigableItems, searching]);

  useEffect(() => {
    if (!scrollKeyboardTarget.current || !resolvedActiveKey) return;
    scrollKeyboardTarget.current = false;
    const row = rowLayouts.current.get(resolvedActiveKey);
    if (!row) return;
    if (row.y < listScrollY.current) {
      listScrollRef.current?.scrollTo?.({ y: Math.max(0, row.y - 4), animated: false });
    } else if (listViewportHeight.current > 0 && row.y + row.height > listScrollY.current + listViewportHeight.current) {
      listScrollRef.current?.scrollTo?.({
        y: Math.max(0, row.y + row.height - listViewportHeight.current + 4),
        animated: false,
      });
    }
  }, [resolvedActiveKey]);

  const bannerText =
    !searching && !canSwitchProvider && activeTab !== PROFILES_TAB && activeTab !== baseProviderId
      ? t("composer.controls.liveProviderHint", { provider: currentProviderLabel })
      : null;

  const listHeaderTitle = searching
    ? null
    : activeTab === PROFILES_TAB
      ? t("composer.controls.profiles")
      : (activeProviderEntry?.label ?? activeTab);

  const renderProfileRow = (profile: PickerAgentProfile) => {
    const enabled = canSelectForProvider(profile.provider);
    const selected = profileMatchesControls(profile, controls, providerTabs);
    const rowKey = `profile:${profile.id}`;
    const summary = formatPickerProfileSummary(profile, providerTabs, t("composer.controls.defaultModel"));
    return (
      <PickerRow
        key={rowKey}
        colors={colors}
        selected={selected}
        highlighted={resolvedActiveKey === rowKey}
        disabled={!enabled}
        label={profile.name}
        secondary={summary}
        leading={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <ProviderGlyph
              providerId={profile.provider}
              hostId={hostId}
              size={14}
              color={profile.color || (selected ? colors.foreground : colors.foregroundMuted)}
            />
          </View>
        }
        trailing={
          selected || !enabled || onOpenProfileEditor ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              {onOpenProfileEditor ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t("composer.controls.editProfile")}: ${profile.name}`}
                  hitSlop={6}
                  onPressIn={(event) => event.stopPropagation()}
                  onPress={() => {
                    onClose();
                    onOpenProfileEditor(profile);
                  }}
                  style={({ pressed }) => ({
                    width: 22,
                    height: 22,
                    borderRadius: 4,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed ? 0.65 : 0.8,
                  })}
                >
                  <Icon name="Pencil" size={12} color={colors.foregroundMuted} />
                </Pressable>
              ) : null}
              {selected ? (
                <Icon name="Check" size={15} color={colors.foregroundMuted} />
              ) : !enabled ? (
                <Icon name="Lock" size={12} color={colors.foregroundMuted} />
              ) : null}
            </View>
          ) : undefined
        }
        onLayout={(y, height) => rowLayouts.current.set(rowKey, { y, height })}
        onPress={() => pickProfile(profile)}
      />
    );
  };

  const renderModelRow = (entry: ProviderCatalogEntry, model: ProviderModelOption, showProviderPrefix: boolean) => {
    const enabled = canSelectForProvider(entry.provider);
    const selected = entry.provider === controls.providerId && model.id === controls.modelId;
    const rowKey = `model:${entry.provider}:${model.id}`;
    const secondary = showProviderPrefix
      ? `${entry.label ?? entry.provider} · ${model.id}`
      : model.id !== model.label
        ? model.id
        : undefined;
    return (
      <PickerRow
        key={rowKey}
        colors={colors}
        selected={selected}
        highlighted={resolvedActiveKey === rowKey}
        disabled={!enabled}
        label={model.label}
        secondary={secondary}
        leading={
          <ProviderGlyph
            providerId={entry.provider}
            hostId={hostId}
            size={14}
            color={selected ? colors.foreground : colors.foregroundMuted}
          />
        }
        trailing={
          selected ? (
            <Icon name="Check" size={15} color={colors.foregroundMuted} />
          ) : !enabled ? (
            <Icon name="Lock" size={12} color={colors.foregroundMuted} />
          ) : model.isDefault ? (
            <Text style={{ fontSize: ui(11), color: colors.foregroundMuted }}>
              {t("composer.controls.defaultModel")}
            </Text>
          ) : undefined
        }
        onLayout={(y, height) => rowLayouts.current.set(rowKey, { y, height })}
        onPress={() => pickModel(entry.provider, model.id)}
      />
    );
  };

  const listContent = (
    <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      {listHeaderTitle ? (
        <View
          style={{
            height: 34,
            paddingHorizontal: 12,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: ui(13), fontWeight: "500", color: colors.foreground }}>
            {listHeaderTitle}
          </Text>
          {activeTab === PROFILES_TAB && onOpenProfileEditor ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("composer.controls.createProfile")}
              hitSlop={6}
              onPress={() => {
                onClose();
                onOpenProfileEditor(null);
              }}
              style={({ pressed }) => ({
                width: 24,
                height: 24,
                borderRadius: 6,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <Icon name="Plus" size={14} color={colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {bannerText ? (
        <View
          style={{
            marginHorizontal: 8,
            marginBottom: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 6,
            backgroundColor: withAlpha(colors.surface2, 0.7),
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Icon name="Lock" size={12} color={colors.foregroundMuted} />
          <Text style={{ flex: 1, fontSize: ui(12), color: colors.foregroundMuted }}>
            {bannerText}
          </Text>
        </View>
      ) : null}
      <ScrollView
        ref={listScrollRef}
        bounces={false}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onLayout={(event) => {
          listViewportHeight.current = event.nativeEvent.layout.height;
        }}
        onScroll={(event) => {
          listScrollY.current = event.nativeEvent.contentOffset.y;
        }}
        style={{ flex: 1, minHeight: 0 }}
        contentContainerStyle={{ paddingHorizontal: 6, paddingTop: listHeaderTitle ? 0 : 6, paddingBottom: 8, gap: 1 }}
      >
        {searching ? (
          filteredProfiles.length === 0 && filteredProviderModels.length === 0 ? (
            <EmptyNotice colors={colors} text={t("composer.controls.noMatches")} />
          ) : (
            <>
              {filteredProfiles.length > 0 ? (
                <>
                  <SectionCaption colors={colors} text={t("composer.controls.profiles")} />
                  {filteredProfiles.map(renderProfileRow)}
                </>
              ) : null}
              {filteredProviderModels.map(({ entry, model }) => renderModelRow(entry, model, true))}
            </>
          )
        ) : activeTab === PROFILES_TAB ? (
          filteredProfiles.length === 0 ? (
            <EmptyNotice colors={colors} text={t("composer.controls.noProfiles")} />
          ) : (
            filteredProfiles.map(renderProfileRow)
          )
        ) : filteredProviderModels.length === 0 ? (
          <EmptyNotice colors={colors} text={t("composer.controls.noModels")} />
        ) : (
          filteredProviderModels.map(({ entry, model }) => renderModelRow(entry, model, false))
        )}
      </ScrollView>
    </View>
  );

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View
        style={{
          height: 40,
          paddingHorizontal: 12,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          borderBottomWidth: 1,
          borderBottomColor: tokens.borderAccent,
        }}
      >
        <Icon name="Search" size={14} color={colors.foregroundMuted} />
        <TextInput
          accessibilityLabel={t("composer.controls.searchPlaceholder")}
          value={query}
          onChangeText={(next) => {
            setQuery(next);
            setActiveKey(null);
          }}
          onKeyPress={(event) => {
            const keyEvent = event.nativeEvent as {
              key?: string;
              shiftKey?: boolean;
              metaKey?: boolean;
              ctrlKey?: boolean;
              altKey?: boolean;
              isComposing?: boolean;
            };
            if (keyEvent.isComposing) return;
            if (keyEvent.key === "ArrowDown" || keyEvent.key === "ArrowUp") {
              if (navigableItems.length === 0) return;
              (event as { preventDefault?: () => void }).preventDefault?.();
              const currentIdx = navigableItems.findIndex((item) => item.key === resolvedActiveKey);
              const step = keyEvent.key === "ArrowDown" ? 1 : -1;
              const nextIdx =
                currentIdx < 0
                  ? (step > 0 ? 0 : navigableItems.length - 1)
                  : (currentIdx + step + navigableItems.length) % navigableItems.length;
              scrollKeyboardTarget.current = true;
              setActiveKey(navigableItems[nextIdx]!.key);
              return;
            }
            if (keyEvent.key === "Enter" && !keyEvent.shiftKey && !keyEvent.metaKey && !keyEvent.ctrlKey && !keyEvent.altKey) {
              const target = navigableItems.find((item) => item.key === resolvedActiveKey);
              if (!target) return;
              (event as { preventDefault?: () => void }).preventDefault?.();
              target.onActivate();
            }
          }}
          placeholder={t("composer.controls.searchPlaceholder")}
          placeholderTextColor={colors.foregroundMuted}
          selectionColor={colors.foreground}
          autoFocus={isWeb && !compact}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={[
            {
              flex: 1,
              minWidth: 0,
              padding: 0,
              height: 24,
              fontSize: ui(14),
              color: colors.foreground,
            },
            isWeb ? ({ outlineWidth: 0, outlineStyle: "none" } as object) : null,
          ]}
        />
        {query.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("composer.controls.clearSearch")}
            hitSlop={8}
            onPress={() => {
              setQuery("");
              setActiveKey(null);
            }}
          >
            <Icon name="X" size={14} color={colors.foregroundMuted} />
          </Pressable>
        ) : null}
        {onRefreshProviders ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("composer.controls.refreshProviders")}
            accessibilityState={{ busy: refreshing, disabled: refreshing }}
            disabled={refreshing}
            hitSlop={6}
            onPress={() => void refresh()}
            style={({ pressed }) => ({
              width: 24,
              height: 24,
              borderRadius: 6,
              alignItems: "center",
              justifyContent: "center",
              opacity: pressed ? 0.65 : 1,
            })}
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={colors.foregroundMuted} />
            ) : (
              <Icon name="RefreshCw" size={13} color={colors.foregroundMuted} />
            )}
          </Pressable>
        ) : null}
      </View>

      {compact ? (
        <View style={{ flex: 1, minHeight: 0 }}>
          {!searching ? (
            <ScrollView
              horizontal
              bounces={false}
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: tokens.borderAccent }}
              contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 8, gap: 6, alignItems: "center" }}
            >
              <RailTabPill
                colors={colors}
                active={activeTab === PROFILES_TAB}
                label={t("composer.controls.profiles")}
                leading={<Icon name="Layers" size={13} color={activeTab === PROFILES_TAB ? colors.foreground : colors.foregroundMuted} />}
                onPress={() => {
                  setActiveKey(null);
                  setActiveTab(PROFILES_TAB);
                }}
              />
              {providerTabs.map((entry) => {
                const active = activeTab === entry.provider;
                return (
                  <RailTabPill
                    key={entry.provider}
                    colors={colors}
                    active={active}
                    dimmed={!canSelectForProvider(entry.provider)}
                    label={entry.label ?? entry.provider}
                    leading={
                      <ProviderGlyph
                        providerId={entry.provider}
                        hostId={hostId}
                        size={13}
                        color={active ? colors.foreground : colors.foregroundMuted}
                      />
                    }
                    onPress={() => {
                      setActiveKey(null);
                      setActiveTab(entry.provider);
                    }}
                  />
                );
              })}
            </ScrollView>
          ) : null}
          {listContent}
        </View>
      ) : (
        <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
          <ScrollView
            bounces={false}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            style={{
              width: 168,
              flexGrow: 0,
              flexShrink: 0,
              borderRightWidth: 1,
              borderRightColor: tokens.borderAccent,
            }}
            contentContainerStyle={{ padding: 6, gap: 2 }}
          >
            <RailButton
              colors={colors}
              active={!searching && activeTab === PROFILES_TAB}
              label={t("composer.controls.profiles")}
              leading={<Icon name="Layers" size={14} color={!searching && activeTab === PROFILES_TAB ? colors.foreground : colors.foregroundMuted} />}
              onPress={() => {
                if (searching) setQuery("");
                setActiveKey(null);
                setActiveTab(PROFILES_TAB);
              }}
            />
            <View style={{ height: 1, marginVertical: 4, marginHorizontal: 4, backgroundColor: tokens.borderAccent }} />
            {providerTabs.map((entry) => {
              const active = !searching && activeTab === entry.provider;
              const locked = !canSelectForProvider(entry.provider);
              return (
                <RailButton
                  key={entry.provider}
                  colors={colors}
                  active={active}
                  dimmed={locked}
                  label={entry.label ?? entry.provider}
                  leading={
                    <ProviderGlyph
                      providerId={entry.provider}
                      hostId={hostId}
                      size={14}
                      color={active ? colors.foreground : colors.foregroundMuted}
                    />
                  }
                  trailing={locked ? <Icon name="Lock" size={11} color={colors.foregroundMuted} /> : undefined}
                  onPress={() => {
                    if (searching) setQuery("");
                    setActiveKey(null);
                    setActiveTab(entry.provider);
                  }}
                />
              );
            })}
          </ScrollView>
          {listContent}
        </View>
      )}
    </View>
  );
}

function RailButton({
  colors,
  active,
  dimmed,
  label,
  leading,
  trailing,
  onPress,
}: {
  colors: Colors;
  active: boolean;
  dimmed?: boolean;
  label: string;
  leading: ReactNode;
  trailing?: ReactNode;
  onPress(): void;
}) {
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 30,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: active || hovered || pressed ? colors.surface2 : "transparent",
        opacity: dimmed && !active ? 0.55 : 1,
      })}
    >
      <View style={{ width: 16, alignItems: "center", justifyContent: "center" }}>{leading}</View>
      <Text
        numberOfLines={1}
        style={{ flex: 1, minWidth: 0, fontSize: ui(13), fontWeight: active ? "500" : "400", color: colors.foreground }}
      >
        {label}
      </Text>
      {trailing}
    </Pressable>
  );
}

function RailTabPill({
  colors,
  active,
  dimmed,
  label,
  leading,
  onPress,
}: {
  colors: Colors;
  active: boolean;
  dimmed?: boolean;
  label: string;
  leading: ReactNode;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        height: 28,
        paddingHorizontal: 10,
        borderRadius: 999,
        backgroundColor: active ? colors.surface2 : pressed ? withAlpha(colors.surface2, 0.7) : "transparent",
        borderWidth: 1,
        borderColor: active ? colors.border : "transparent",
        opacity: dimmed && !active ? 0.55 : 1,
      })}
    >
      {leading}
      <Text numberOfLines={1} style={{ fontSize: ui(13), fontWeight: active ? "500" : "400", color: colors.foreground }}>
        {label}
      </Text>
    </Pressable>
  );
}

function PickerRow({
  colors,
  selected,
  highlighted,
  disabled,
  label,
  secondary,
  leading,
  trailing,
  onLayout,
  onPress,
}: {
  colors: Colors;
  selected: boolean;
  highlighted?: boolean;
  disabled?: boolean;
  label: string;
  secondary?: string;
  leading: ReactNode;
  trailing?: ReactNode;
  onLayout?(y: number, height: number): void;
  onPress(): void;
}) {
  const { hovered, hoverProps } = useHover();
  const tokens = nativeTokens(colors);
  const activeFill = selected || highlighted || (!disabled && hovered);
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      onLayout={
        onLayout
          ? (event) => onLayout(event.nativeEvent.layout.y, event.nativeEvent.layout.height)
          : undefined
      }
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 32,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: highlighted && !disabled ? tokens.borderAccent : "transparent",
        backgroundColor: activeFill || (!disabled && pressed) ? colors.surface2 : "transparent",
        opacity: disabled ? 0.45 : 1,
      })}
    >
      <View style={{ width: 16, flexShrink: 0, alignItems: "center", justifyContent: "center" }}>{leading}</View>
      <Text numberOfLines={1} style={{ flexShrink: 0, maxWidth: secondary ? "58%" : undefined, fontSize: ui(14), color: colors.foreground }}>
        {label}
      </Text>
      {secondary ? (
        <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: ui(12), color: colors.foregroundMuted }}>
          {secondary}
        </Text>
      ) : null}
      {trailing ? (
        <View style={{ marginLeft: "auto", flexShrink: 0, paddingLeft: 6, alignItems: "center", justifyContent: "center" }}>
          {trailing}
        </View>
      ) : null}
    </Pressable>
  );
}

function SectionCaption({ colors, text }: { colors: Colors; text: string }) {
  return (
    <Text style={{ paddingHorizontal: 8, paddingTop: 4, paddingBottom: 2, fontSize: ui(11), fontWeight: "500", color: colors.foregroundMuted }}>
      {text}
    </Text>
  );
}

function EmptyNotice({ colors, text }: { colors: Colors; text: string }) {
  return (
    <View style={{ paddingHorizontal: 12, paddingVertical: 20, alignItems: "center" }}>
      <Text style={{ fontSize: ui(13), color: colors.foregroundMuted, textAlign: "center" }}>{text}</Text>
    </View>
  );
}
