import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { DashboardFilter } from "../../shared/dashboard";
import { useHover, withAlpha, type NativeTokens } from "../native";
import { ui } from "../typography";
import { noSelect, type Colors, type DashboardTranslator } from "./DashboardPrimitives";

export interface DashboardToolbarProps {
  colors: Colors;
  tokens: NativeTokens;
  t: DashboardTranslator;
  compact: boolean;
  botCount: number;
  summary: { running: number; attention: number; idle: number; closed: number };
  filter: DashboardFilter;
  showClosed: boolean;
  refreshing: boolean;
  onFilterChange(next: DashboardFilter): void;
  onToggleClosed(): void;
  onRefresh(): void;
}

export function DashboardToolbar({
  colors,
  tokens,
  t,
  compact,
  botCount,
  summary,
  filter,
  showClosed,
  refreshing,
  onFilterChange,
  onToggleClosed,
  onRefresh,
}: DashboardToolbarProps) {
  const filters: { id: DashboardFilter; label: string; count?: number; dotColor?: string }[] = [
    { id: "all", label: t("filters.all"), count: botCount },
    { id: "running", label: t("filters.running"), count: summary.running, dotColor: tokens.statusDotRunning },
    { id: "attention", label: t("filters.attention"), count: summary.attention, dotColor: tokens.statusDotWarning },
    { id: "idle", label: t("filters.idle"), count: summary.idle, dotColor: tokens.statusDotSuccess },
  ];

  return (
    <View
      style={{
        paddingHorizontal: compact ? 12 : 20,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface0,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        {filters.map((item) => (
          <FilterChip
            key={item.id}
            colors={colors}
            tokens={tokens}
            label={item.label}
            count={item.count}
            dotColor={item.dotColor}
            active={filter === item.id}
            onPress={() => onFilterChange(item.id)}
          />
        ))}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <ToggleButton
          colors={colors}
          tokens={tokens}
          icon={showClosed ? "Eye" : "EyeOff"}
          label={summary.closed > 0 ? t("toolbar.closedCount", { count: summary.closed }) : t("toolbar.showClosed")}
          active={showClosed}
          dimmed={filter !== "all"}
          onPress={onToggleClosed}
        />
        <ActionButton
          colors={colors}
          tokens={tokens}
          icon="RefreshCw"
          label={refreshing ? t("toolbar.refreshing") : t("toolbar.refresh")}
          disabled={refreshing}
          onPress={onRefresh}
        />
      </View>
    </View>
  );
}

function FilterChip({
  colors,
  tokens,
  label,
  count,
  dotColor,
  active,
  onPress,
}: {
  colors: Colors;
  tokens: NativeTokens;
  label: string;
  count?: number;
  dotColor?: string;
  active: boolean;
  onPress(): void;
}) {
  const { hovered, hoverProps } = useHover();
  const activeBg = withAlpha(colors.accent, tokens.dark ? 0.2 : 0.12);
  const activeBorder = withAlpha(colors.accent, tokens.dark ? 0.45 : 0.35);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 5,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: active ? activeBorder : hovered ? tokens.borderAccent : colors.border,
          backgroundColor: active ? activeBg : pressed ? colors.surface2 : hovered ? colors.surface1 : "transparent",
        },
        noSelect,
      ]}
    >
      {dotColor ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dotColor }} /> : null}
      <Text style={{ fontSize: ui(12), fontWeight: active ? "600" : "400", color: active ? colors.foreground : colors.foregroundMuted }}>
        {label}
      </Text>
      {typeof count === "number" && count > 0 ? (
        <Text style={{ fontSize: ui(11), fontWeight: "500", color: active ? colors.foreground : tokens.foregroundExtraMuted }}>
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}

function ToggleButton({
  colors,
  tokens,
  icon,
  label,
  active,
  dimmed,
  onPress,
}: {
  colors: Colors;
  tokens: NativeTokens;
  icon: string;
  label: string;
  active: boolean;
  dimmed?: boolean;
  onPress(): void;
}) {
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          paddingHorizontal: 9,
          paddingVertical: 5,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: hovered ? tokens.borderAccent : colors.border,
          backgroundColor: pressed ? colors.surface2 : hovered ? colors.surface1 : "transparent",
          opacity: dimmed ? 0.55 : 1,
        },
        noSelect,
      ]}
    >
      <Icon name={icon} size={13} color={active ? colors.foreground : colors.foregroundMuted} />
      <Text style={{ fontSize: ui(12), color: active ? colors.foreground : colors.foregroundMuted }}>{label}</Text>
    </Pressable>
  );
}

function ActionButton({
  colors,
  tokens,
  icon,
  label,
  disabled,
  onPress,
}: {
  colors: Colors;
  tokens: NativeTokens;
  icon: string;
  label: string;
  disabled?: boolean;
  onPress(): void;
}) {
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          paddingHorizontal: 9,
          paddingVertical: 5,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: hovered ? tokens.borderAccent : colors.border,
          backgroundColor: pressed ? colors.surface2 : hovered ? colors.surface1 : "transparent",
          opacity: disabled ? 0.5 : 1,
        },
        noSelect,
      ]}
    >
      <Icon name={icon} size={13} color={colors.foregroundMuted} />
      <Text style={{ fontSize: ui(12), color: colors.foregroundMuted }}>{label}</Text>
    </Pressable>
  );
}
