import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Modal, SettingsRow } from "@getpaseo/plugin/client/ui";
import { useMemo, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { nativeTokens, useHover } from "../native";
import { ui } from "../typography";
import { MenuEntries, measureAnchor, useMenu, type MenuEntry } from "./Menu";

type Colors = PluginTheme["colors"];

const SELECT_MIN_WIDTH = 240;
const SELECT_MAX_HEIGHT = 360;

export interface SelectOption<Value extends string = string> {
  label: string;
  value: Value;
}

export interface SelectRowProps<Value extends string = string> {
  colors: Colors;
  label: string;
  hint?: string;
  error?: string | null;
  value: Value;
  options: readonly SelectOption<Value>[];
  onValueChange(value: Value): void;
  disabled?: boolean;
  /**
   * Present choices in a Paseo Modal instead of the ambient MenuProvider.
   * Needed inside a Modal (whose portal renders above MenuProvider) or on
   * screens mounted outside MenuProvider (such as Paseo Settings > Plugins).
   */
  inModal?: boolean;
  testID?: string;
}

/**
 * Scrollable counterpart to Paseo's SettingsSelect. Paseo's SettingsSelect opens
 * an unscrollable popover on both desktop and phones, so long lists such as
 * providers and models clip past the viewport. This keeps SettingsRow and
 * DropdownTrigger geometry, opens MenuProvider's scrollable popover on desktop
 * and scrollable sheet on compact screens, and falls back to a scrollable Modal
 * when rendered inside a Modal or outside MenuProvider.
 */
export function SelectRow<Value extends string = string>({
  colors,
  label,
  hint,
  error,
  value,
  options,
  onValueChange,
  disabled,
  inModal,
  testID,
}: SelectRowProps<Value>) {
  const { width: windowWidth } = useWindowDimensions();
  const compact = windowWidth < 720;
  const menu = useMenu();
  const tokens = nativeTokens(colors);
  const { hovered, hoverProps } = useHover();
  const triggerRef = useRef<View>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const selectedLabel = options.find((option) => option.value === value)?.label ?? value;
  const inactive = Boolean(disabled || options.length === 0);
  const useModal = Boolean(inModal || !menu.provided);

  const entries = useMemo<MenuEntry[]>(
    () =>
      options.map((option) => ({
        label: option.label,
        selected: option.value === value,
        onSelect: () => onValueChange(option.value),
      })),
    [options, value, onValueChange],
  );

  const openPicker = () => {
    if (inactive) return;
    if (useModal) {
      setModalOpen(true);
      return;
    }
    void measureAnchor(triggerRef).then((anchor) => {
      menu.open({
        anchor: anchor ?? { x: 0, y: 0, width: 0, height: 0 },
        align: "end",
        width: Math.max(SELECT_MIN_WIDTH, Math.round(anchor?.width ?? 0)),
        maxHeight: SELECT_MAX_HEIGHT,
        title: label,
        entries,
      });
    });
  };

  return (
    <SettingsRow label={label} hint={hint} error={error} testID={testID}>
      <Pressable
        ref={triggerRef}
        collapsable={false}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selectedLabel}`}
        accessibilityState={{ disabled: inactive, expanded: modalOpen }}
        disabled={inactive}
        onPress={openPicker}
        {...hoverProps}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          minHeight: compact ? 44 : 32,
          paddingHorizontal: compact ? 16 : 12,
          borderRadius: compact ? 16 : 12,
          borderWidth: 1,
          borderColor: tokens.borderAccent,
          backgroundColor: hovered && !inactive ? colors.surface2 : "transparent",
          maxWidth: "100%",
          opacity: inactive ? 0.5 : pressed ? 0.85 : 1,
        })}
      >
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui(14), color: colors.foreground }}>
          {selectedLabel}
        </Text>
        <View style={{ transform: [{ translateY: 1 }] }}>
          <Icon name="ChevronDown" size={14} color={colors.foregroundMuted} />
        </View>
      </Pressable>
      {modalOpen ? (
        <Modal title={label} open onOpenChange={(next) => !next && setModalOpen(false)}>
          <Modal.Content contentContainerStyle={{ padding: 8, gap: 0 }}>
            <MenuEntries colors={colors} entries={entries} compact={compact} onClose={() => setModalOpen(false)} />
          </Modal.Content>
        </Modal>
      ) : null}
    </SettingsRow>
  );
}
