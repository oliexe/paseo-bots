import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, type MutableRefObject, type ReactNode, type RefObject } from "react";
import { Pressable, Text, View, type LayoutRectangle } from "react-native";
import { useHover } from "../../native";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";
import { ui } from "../../typography";
import { measureAnchor, useMenu, type MenuEntry } from "../../ui/Menu";
import { tooltip } from "../../ui/Tooltip";
import {
  modeIconName,
  modelSelectionPatch,
  profileDraftOverride,
  profileLivePatch,
  resolveProviderSelection,
  type ChatConfigPatch,
  type ChatControlOverride,
  type PickerAgentProfile,
  type ProviderCatalogEntry,
  type ProviderOptionControl,
  type ResolvedChatControls,
  type StagedProviderSwitch,
} from "./controls-logic";
import { ModelProfilePicker, ProviderGlyph, type PickerRefreshResult } from "./ModelProfilePicker";
import type { AgentStepsLevel } from "../stream/model";

type Colors = PluginTheme["colors"];
const FALLBACK_ANCHOR: LayoutRectangle = { x: 0, y: 0, width: 0, height: 0 };

export interface AgentControlsProps {
  colors: Colors;
  hostId?: string;
  compact: boolean;
  controls: ResolvedChatControls;
  baseProviderId?: string;
  canConfigureBaseProvider?: boolean;
  providers?: readonly ProviderCatalogEntry[];
  profiles?: readonly PickerAgentProfile[];
  canSwitchProvider?: boolean;
  onRefreshProviders?(): Promise<PickerRefreshResult | void>;
  onOpenProfileEditor?(profile: PickerAgentProfile | null): void;
  onSetOptions?(options: Record<string, unknown>): void;
  showAgentControls?: boolean;
  stepsLevel?: AgentStepsLevel;
  onStepsLevelChange?(level: AgentStepsLevel): void;
  busy: boolean;
  openModelRef?: MutableRefObject<(() => void) | null>;
  onDraftOverride?(patch: ChatControlOverride): void;
  onStageSwitch?(next: StagedProviderSwitch | null): void;
  onPatch(patch: ChatConfigPatch, optionsPatch?: Record<string, unknown>): void;
}

function optionIconName(raw: string | undefined, fallback: string): string {
  if (!raw?.trim()) return fallback;
  return raw
    .trim()
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
}

/** Compact Paseo-style toolbar button matching Paseo's `toolbarContentSlot` / `toolbarIconOnly`. */
function ControlTrigger({
  colors,
  anchorRef,
  label,
  hint,
  iconOnly,
  hideChevron,
  selectedAccent,
  editable,
  busy,
  maxWidth,
  leading,
  text,
  onPress,
}: {
  colors: Colors;
  anchorRef?: RefObject<View | null>;
  label: string;
  hint: string;
  iconOnly: boolean;
  hideChevron?: boolean;
  selectedAccent?: boolean;
  editable: boolean;
  busy: boolean;
  maxWidth?: number;
  leading: (color: string) => ReactNode;
  text: string | null;
  onPress(): void;
}) {
  const { hovered, hoverProps } = useHover();
  const active = editable && hovered && !busy;
  const fg = selectedAccent ? colors.accent : active ? colors.foreground : colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...tooltip(hint)}
      disabled={!editable || busy}
      onPress={onPress}
      {...hoverProps}
      style={{
        height: 28,
        ...(iconOnly ? { width: 28, paddingHorizontal: 0, justifyContent: "center" as const } : { paddingHorizontal: 8 }),
        borderRadius: 8,
        flexDirection: "row",
        alignItems: "center",
        gap: iconOnly ? 0 : 4,
        flexShrink: iconOnly ? 0 : 1,
        minWidth: 0,
        backgroundColor: active ? colors.surface2 : "transparent",
        opacity: busy ? 0.6 : editable ? 1 : 0.72,
      }}
    >
      <View
        ref={anchorRef}
        collapsable={false}
        style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0, flexShrink: iconOnly ? 0 : 1 }}
      >
        {leading(fg)}
        {!iconOnly && text ? (
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            style={{ color: fg, fontSize: ui(12), fontWeight: "500", flexShrink: 1, ...(maxWidth ? { maxWidth } : {}) }}
          >
            {text}
          </Text>
        ) : null}
        {!iconOnly && !hideChevron && editable ? <Icon name="ChevronDown" size={11} color={colors.foregroundMuted} /> : null}
      </View>
    </Pressable>
  );
}

function OptionSelectControl({
  colors,
  control,
  value,
  compact,
  editable,
  busy,
  readOnlyHint,
  onSelect,
}: {
  colors: Colors;
  control: Extract<ProviderOptionControl, { type: "select" }>;
  value: unknown;
  compact: boolean;
  editable: boolean;
  busy: boolean;
  readOnlyHint: string | null;
  onSelect(value: string): void;
}) {
  const menu = useMenu();
  const ref = useRef<View>(null);
  const activeValue = typeof value === "string" ? value : (control.defaultValue ?? control.choices[0]?.value ?? "");
  const activeChoice = control.choices.find((choice) => choice.value === activeValue);
  const currentLabel = activeChoice?.label ?? activeValue;
  const icon = optionIconName(control.icon, "SlidersHorizontal");
  const iconOnly = compact || control.desktopTrigger === "icon";
  const open = async () => {
    if (!editable || busy || control.choices.length === 0) return;
    const anchor = (await measureAnchor(ref)) ?? FALLBACK_ANCHOR;
    menu.open({
      anchor,
      align: "start",
      width: 260,
      title: control.label,
      entries: control.choices.map((choice) => ({
        label: choice.label,
        selected: choice.value === activeValue,
        trailing: choice.description,
        onSelect: () => onSelect(choice.value),
      })),
    });
  };
  return (
    <ControlTrigger
      colors={colors}
      anchorRef={ref}
      label={`${control.label}: ${currentLabel}`}
      hint={readOnlyHint ?? control.tooltip ?? `${control.label}: ${currentLabel}`}
      iconOnly={iconOnly}
      editable={editable && control.choices.length > 0}
      busy={busy}
      maxWidth={96}
      leading={(color) => <Icon name={icon} size={13} color={color} />}
      text={currentLabel}
      onPress={() => void open()}
    />
  );
}

/** Compact 3-dot indicator so the current detail level stays visible without tooltips on native/narrow screens. */
function StepsCompactGlyph({ level, color, mutedColor }: { level: AgentStepsLevel; color: string; mutedColor: string }) {
  const activeDots = level === "simple" ? 1 : level === "standard" ? 2 : 3;
  return (
    <View testID={`agent-steps-dots-${activeDots}`} style={{ alignItems: "center", justifyContent: "center", gap: 2 }}>
      <Icon name="Layers" size={12} color={color} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
        {[1, 2, 3].map((dot) => (
          <View
            key={dot}
            style={{
              width: 3,
              height: 3,
              borderRadius: 1.5,
              backgroundColor: dot <= activeDots ? color : mutedColor,
              opacity: dot <= activeDots ? 1 : 0.28,
            }}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Paseo-parity Model, Thinking, Mode, and Agent steps controls rendered in the composer's bottom toolbar.
 * Narrow compact layouts fold Thinking, Mode, and Agent steps into 28x28 triggers to preserve model label space.
 */
export function AgentControls({
  colors,
  hostId,
  compact,
  controls,
  baseProviderId = controls.providerId,
  canConfigureBaseProvider = controls.canEdit,
  providers,
  profiles,
  canSwitchProvider = false,
  onRefreshProviders,
  onOpenProfileEditor,
  onSetOptions,
  showAgentControls = true,
  stepsLevel,
  onStepsLevelChange,
  busy,
  openModelRef,
  onDraftOverride,
  onStageSwitch,
  onPatch,
}: AgentControlsProps) {
  const t = useStrings(chatStrings);
  const menu = useMenu();
  const modelRef = useRef<View>(null);
  const thinkingRef = useRef<View>(null);
  const modeRef = useRef<View>(null);
  const stepsRef = useRef<View>(null);

  const pickerProviders = useMemo<readonly ProviderCatalogEntry[]>(() => {
    if (providers && providers.length > 0) return providers;
    if (!controls.providerId) return [];
    return [{ provider: controls.providerId, label: controls.providerId, models: controls.models, modes: controls.modes }];
  }, [providers, controls.providerId, controls.models, controls.modes]);

  const canOpenModelPicker =
    (controls.canEdit && controls.models.length > 0) ||
    (canSwitchProvider && ((providers?.length ?? 0) > 1 || (profiles?.length ?? 0) > 0));

  const openAnchoredMenu = async (
    anchorRef: RefObject<View | null>,
    title: string,
    entries: MenuEntry[],
  ) => {
    if (!controls.canEdit || busy || entries.length === 0) return;
    const anchor = (await measureAnchor(anchorRef)) ?? FALLBACK_ANCHOR;
    menu.open({ anchor, align: "start", width: 260, title, entries });
  };

  const openModelMenu = () => {
    if (!canOpenModelPicker || busy) return;
    void (async () => {
      const anchor = (await measureAnchor(modelRef)) ?? FALLBACK_ANCHOR;
      menu.open({
        anchor,
        align: "start",
        width: 520,
        maxHeight: 380,
        title: t("composer.controls.model"),
        render: (onClose) => (
          <ModelProfilePicker
            colors={colors}
            hostId={hostId}
            compact={compact}
            controls={controls}
            baseProviderId={baseProviderId}
            canConfigureBaseProvider={canConfigureBaseProvider}
            providers={pickerProviders}
            profiles={profiles ?? []}
            canSwitchProvider={canSwitchProvider}
            onRefreshProviders={onRefreshProviders}
            onOpenProfileEditor={onOpenProfileEditor}
            onSelectModel={(providerId, modelId) => {
              if (onStageSwitch) {
                if (providerId === baseProviderId) {
                  onStageSwitch(null);
                  if (!canConfigureBaseProvider) return;
                  const baseEntry = pickerProviders.find((entry) => entry.provider === baseProviderId);
                  const baseModels = (baseEntry?.models ?? controls.models).filter((model) => model.isSelectable !== false);
                  onPatch(modelSelectionPatch(modelId, controls.providerId === baseProviderId ? controls.thinkingOptionId : null, baseModels));
                  return;
                }
                const next = resolveProviderSelection(providerId, modelId, controls.modeId, controls.thinkingOptionId, pickerProviders);
                onStageSwitch({
                  provider: providerId,
                  model: next.model ?? modelId,
                  thinkingOptionId: next.thinkingOptionId ?? null,
                  modeId: next.modeId ?? null,
                });
                return;
              }
              if (providerId === controls.providerId) {
                onPatch(modelSelectionPatch(modelId, controls.thinkingOptionId, controls.models));
                return;
              }
              if (canSwitchProvider && onDraftOverride) {
                onDraftOverride(
                  resolveProviderSelection(providerId, modelId, controls.modeId, controls.thinkingOptionId, pickerProviders),
                );
              }
            }}
            onSelectProfile={(profile) => {
              const profileOptions =
                profile.options && Object.keys(profile.options).length > 0 ? { ...profile.options } : undefined;
              if (onStageSwitch) {
                if (profile.provider === baseProviderId) {
                  onStageSwitch(null);
                  if (!canConfigureBaseProvider) return;
                  const baseEntry = pickerProviders.find((entry) => entry.provider === baseProviderId);
                  const baseModels = (baseEntry?.models ?? controls.models).filter((model) => model.isSelectable !== false);
                  const baseModes = baseEntry?.modes ?? controls.modes;
                  const patch = profileLivePatch(profile, { ...controls, providerId: baseProviderId, models: baseModels, modes: baseModes });
                  if (patch || profileOptions) onPatch(patch ?? {}, profileOptions);
                  return;
                }
                const next = profileDraftOverride(profile, pickerProviders);
                onStageSwitch({
                  provider: profile.provider,
                  model: next.model ?? null,
                  thinkingOptionId: next.thinkingOptionId ?? null,
                  modeId: next.modeId ?? null,
                  ...(next.options ? { options: next.options } : {}),
                });
                return;
              }
              if (canSwitchProvider && onDraftOverride) {
                onDraftOverride(profileDraftOverride(profile, pickerProviders));
                return;
              }
              const patch = profileLivePatch(profile, controls);
              if (patch || profileOptions) onPatch(patch ?? {}, profileOptions);
            }}
            onClose={onClose}
          />
        ),
      });
    })();
  };

  const openThinkingMenu = () => {
    void openAnchoredMenu(
      thinkingRef,
      t("composer.controls.thinking"),
      controls.thinkingOptions.map((option) => ({
        label: option.label,
        icon: "Brain",
        selected: option.id === controls.thinkingOptionId,
        trailing: option.isDefault ? t("composer.controls.defaultModel") : undefined,
        onSelect: () => onPatch({ thinkingOptionId: option.id }),
      })),
    );
  };

  const openModeMenu = () => {
    void openAnchoredMenu(
      modeRef,
      t("composer.controls.mode"),
      controls.modes.map((mode) => ({
        label: mode.label,
        icon: modeIconName(mode.id),
        selected: mode.id === controls.modeId,
        onSelect: () => onPatch({ modeId: mode.id }),
      })),
    );
  };

  const openStepsMenu = async () => {
    if (!stepsLevel || !onStepsLevelChange) return;
    const anchor = (await measureAnchor(stepsRef)) ?? FALLBACK_ANCHOR;
    const options: { level: AgentStepsLevel; label: string; hint: string }[] = [
      { level: "simple", label: t("composer.steps.simple"), hint: t("composer.steps.simpleHint") },
      { level: "standard", label: t("composer.steps.standard"), hint: t("composer.steps.standardHint") },
      { level: "detailed", label: t("composer.steps.detailed"), hint: t("composer.steps.detailedHint") },
    ];
    menu.open({
      anchor,
      align: "start",
      width: 264,
      title: t("composer.steps.title"),
      entries: options.map((option) => ({
        label: option.label,
        selected: option.level === stepsLevel,
        trailing: option.hint,
        onSelect: () => onStepsLevelChange(option.level),
      })),
    });
  };

  useEffect(() => {
    if (!openModelRef) return;
    openModelRef.current = openModelMenu;
    return () => {
      if (openModelRef.current === openModelMenu) openModelRef.current = null;
    };
  });

  const readOnlyHint =
    controls.readOnlyReason === "closed"
      ? t("composer.controls.readOnlyClosed")
      : controls.readOnlyReason === "remote"
        ? t("composer.controls.readOnlyOtherHost")
        : null;

  const hasProvider = showAgentControls && Boolean(controls.providerId);
  const hasModels = showAgentControls && controls.models.length > 0;
  const hasThinking = showAgentControls && controls.thinkingOptions.length > 0;
  const hasModes = showAgentControls && controls.modes.length > 0;
  const hasOptions = showAgentControls && controls.optionControls.length > 0;
  const hasSteps = Boolean(stepsLevel && onStepsLevelChange);
  if (!hasProvider && !hasModels && !hasThinking && !hasModes && !hasOptions && !hasSteps) return null;

  const stepsLabel = stepsLevel ? t(`composer.steps.${stepsLevel}`) : "";

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 2, minWidth: 0, flexShrink: 1 }}>
      {hasProvider ? (
        <ControlTrigger
          colors={colors}
          anchorRef={modelRef}
          label={`${t("composer.controls.model")}: ${controls.modelLabel}`}
          hint={readOnlyHint ?? t("composer.controls.selectModel")}
          iconOnly={false}
          editable={canOpenModelPicker}
          busy={busy}
          maxWidth={compact ? 116 : 156}
          leading={(color) => <ProviderGlyph providerId={controls.providerId} hostId={hostId} size={13} color={color} />}
          text={controls.modelLabel}
          onPress={openModelMenu}
        />
      ) : null}
      {hasThinking ? (
        <ControlTrigger
          colors={colors}
          anchorRef={thinkingRef}
          label={`${t("composer.controls.thinking")}: ${controls.thinkingLabel ?? ""}`}
          hint={readOnlyHint ?? (compact && controls.thinkingLabel ? `${t("composer.controls.thinking")}: ${controls.thinkingLabel}` : t("composer.controls.selectThinking"))}
          iconOnly={compact}
          editable={controls.canEdit}
          busy={busy}
          maxWidth={96}
          leading={(color) => <Icon name="Brain" size={13} color={color} />}
          text={controls.thinkingLabel}
          onPress={openThinkingMenu}
        />
      ) : null}
      {hasModes ? (
        <ControlTrigger
          colors={colors}
          anchorRef={modeRef}
          label={`${t("composer.controls.mode")}: ${controls.modeLabel ?? ""}`}
          hint={readOnlyHint ?? (compact && controls.modeLabel ? `${t("composer.controls.mode")}: ${controls.modeLabel}` : t("composer.controls.selectMode"))}
          iconOnly={compact}
          editable={controls.canEdit}
          busy={busy}
          maxWidth={112}
          leading={(color) => <Icon name={modeIconName(controls.modeId)} size={13} color={color} />}
          text={controls.modeLabel}
          onPress={openModeMenu}
        />
      ) : null}
      {hasOptions
        ? controls.optionControls.map((control) =>
            control.type === "toggle" ? (
              <ControlTrigger
                key={control.key}
                colors={colors}
                label={control.label}
                hint={readOnlyHint ?? control.tooltip ?? control.description ?? control.label}
                iconOnly={compact}
                hideChevron
                selectedAccent={Boolean(controls.optionValues[control.key] ?? control.defaultValue)}
                editable={controls.canEdit && Boolean(onSetOptions)}
                busy={busy}
                maxWidth={96}
                leading={(color) => <Icon name={optionIconName(control.icon, "Sparkles")} size={13} color={color} />}
                text={control.label}
                onPress={() => onSetOptions?.({ [control.key]: !Boolean(controls.optionValues[control.key] ?? control.defaultValue) })}
              />
            ) : (
              <OptionSelectControl
                key={control.key}
                colors={colors}
                control={control}
                value={controls.optionValues[control.key]}
                compact={compact}
                editable={controls.canEdit && Boolean(onSetOptions)}
                busy={busy}
                readOnlyHint={readOnlyHint}
                onSelect={(nextValue) => onSetOptions?.({ [control.key]: nextValue })}
              />
            ),
          )
        : null}
      {hasSteps ? (
        <ControlTrigger
          colors={colors}
          anchorRef={stepsRef}
          label={`${t("composer.steps.title")}: ${stepsLabel}`}
          hint={`${t("composer.steps.title")}: ${stepsLabel}`}
          iconOnly={compact}
          editable={true}
          busy={false}
          maxWidth={96}
          leading={(color) =>
            compact ? (
              <StepsCompactGlyph level={stepsLevel!} color={color} mutedColor={colors.foregroundMuted} />
            ) : (
              <Icon name="Layers" size={13} color={color} />
            )
          }
          text={stepsLabel}
          onPress={() => void openStepsMenu()}
        />
      ) : null}
    </View>
  );
}
