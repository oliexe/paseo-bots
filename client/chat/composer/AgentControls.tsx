import type { PluginTheme } from "@getpaseo/plugin";
import * as pluginUi from "@getpaseo/plugin/client/ui";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, type ComponentType, type MutableRefObject, type ReactNode, type RefObject } from "react";
import { Pressable, Text, View, type LayoutRectangle } from "react-native";
import { useHover } from "../../native";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";
import { ui } from "../../typography";
import { measureAnchor, useMenu } from "../../ui/Menu";
import { tooltip } from "../../ui/Tooltip";
import {
  modeIconName,
  modelSelectionPatch,
  type ChatConfigPatch,
  type ResolvedChatControls,
} from "./controls-logic";
import type { AgentStepsLevel } from "../stream/model";

type Colors = PluginTheme["colors"];
type ProviderIconComponent = ComponentType<{ provider: string; hostId?: string; size?: number; color?: string }>;

const HostProviderIcon = (() => {
  try {
    return (pluginUi as { ProviderIcon?: ProviderIconComponent }).ProviderIcon;
  } catch {
    return undefined;
  }
})();
const FALLBACK_ANCHOR: LayoutRectangle = { x: 0, y: 0, width: 0, height: 0 };

export interface AgentControlsProps {
  colors: Colors;
  hostId?: string;
  compact: boolean;
  controls: ResolvedChatControls;
  showAgentControls?: boolean;
  stepsLevel?: AgentStepsLevel;
  onStepsLevelChange?(level: AgentStepsLevel): void;
  busy: boolean;
  openModelRef?: MutableRefObject<(() => void) | null>;
  onPatch(patch: ChatConfigPatch): void;
}

function ProviderGlyph({ providerId, hostId, size, color }: { providerId: string; hostId?: string; size: number; color: string }) {
  if (HostProviderIcon && providerId) {
    return <HostProviderIcon provider={providerId} {...(hostId ? { hostId } : {})} size={size} color={color} />;
  }
  return <Icon name="Sparkles" size={size} color={color} />;
}

/** Compact Paseo-style toolbar button matching Paseo's `toolbarContentSlot` / `toolbarIconOnly`. */
function ControlTrigger({
  colors,
  anchorRef,
  label,
  hint,
  iconOnly,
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
  editable: boolean;
  busy: boolean;
  maxWidth?: number;
  leading: (color: string) => ReactNode;
  text: string | null;
  onPress(): void;
}) {
  const { hovered, hoverProps } = useHover();
  const active = editable && hovered && !busy;
  const fg = active ? colors.foreground : colors.foregroundMuted;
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
        {!iconOnly && editable ? <Icon name="ChevronDown" size={11} color={colors.foregroundMuted} /> : null}
      </View>
    </Pressable>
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
  showAgentControls = true,
  stepsLevel,
  onStepsLevelChange,
  busy,
  openModelRef,
  onPatch,
}: AgentControlsProps) {
  const t = useStrings(chatStrings);
  const menu = useMenu();
  const modelRef = useRef<View>(null);
  const thinkingRef = useRef<View>(null);
  const modeRef = useRef<View>(null);
  const stepsRef = useRef<View>(null);

  const openAnchoredMenu = async (
    anchorRef: RefObject<View | null>,
    title: string,
    entries: Parameters<typeof menu.open>[0]["entries"],
  ) => {
    if (!controls.canEdit || busy || entries.length === 0) return;
    const anchor = (await measureAnchor(anchorRef)) ?? FALLBACK_ANCHOR;
    menu.open({ anchor, align: "start", width: 260, title, entries });
  };

  const openModelMenu = () => {
    void openAnchoredMenu(
      modelRef,
      t("composer.controls.model"),
      controls.models.map((model) => ({
        label: model.label,
        leading: <ProviderGlyph providerId={controls.providerId} hostId={hostId} size={14} color={colors.foregroundMuted} />,
        selected: model.id === controls.modelId,
        trailing: model.isDefault ? t("composer.controls.defaultModel") : undefined,
        onSelect: () => onPatch(modelSelectionPatch(model.id, controls.thinkingOptionId, controls.models)),
      })),
    );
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
  const hasSteps = Boolean(stepsLevel && onStepsLevelChange);
  if (!hasProvider && !hasModels && !hasThinking && !hasModes && !hasSteps) return null;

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
          editable={controls.canEdit && hasModels}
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
