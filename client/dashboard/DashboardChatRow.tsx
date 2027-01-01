import { Icon } from "@getpaseo/plugin/client/ui";
import { useRef } from "react";
import { Pressable, Text, View, type LayoutRectangle } from "react-native";
import { displayTitle } from "../../shared/chat";
import { chatHighlightStyle, type ChatHighlightColor, type DashboardLampInfo } from "../../shared/dashboard";
import type { BotChat } from "../chat-directory";
import { useHover, withAlpha, type NativeTokens } from "../native";
import { ui } from "../typography";
import { contextMenuProps, measureAnchor } from "../ui/Menu";
import { tooltip } from "../ui/Tooltip";
import { formatRelativeTime, lampLabel, noSelect, StatusLamp, type Colors, type DashboardTranslator } from "./DashboardPrimitives";

export function DashboardChatRow({
  chat,
  lamp,
  pinned,
  highlight,
  compact,
  colors,
  tokens,
  t,
  onPress,
  onTogglePin,
  onContextMenu,
}: {
  chat: BotChat;
  lamp: DashboardLampInfo;
  pinned: boolean;
  highlight?: ChatHighlightColor;
  compact: boolean;
  colors: Colors;
  tokens: NativeTokens;
  t: DashboardTranslator;
  onPress(): void;
  onTogglePin(): void;
  onContextMenu(anchor: LayoutRectangle): void;
}) {
  const rowRef = useRef<View>(null);
  const { hovered: rowHovered, hoverProps: rowHoverProps } = useHover();
  const { hovered: pinHovered, hoverProps: pinHoverProps } = useHover();
  const chatTitle = displayTitle(chat.title);
  const statusText = lampLabel(lamp, t);
  const statusTint =
    lamp.kind === "running"
      ? tokens.statusDotRunning
      : lamp.kind === "permission"
        ? tokens.statusDotWarning
        : lamp.kind === "error"
          ? tokens.statusDotDanger
          : lamp.kind === "idle" && lamp.attention
            ? tokens.statusDotSuccess
            : tokens.foregroundExtraMuted;
  const relTime = formatRelativeTime(chat.activityAt || chat.updatedAt || chat.createdAt, t);
  const showPinButton = pinned || rowHovered || pinHovered || compact;
  const hl = chatHighlightStyle(highlight, tokens.dark, rowHovered || pinHovered);
  const pinLabel = pinned ? t("card.unpinChat") : t("card.pinChat");
  const openLongPressMenu = () => {
    void measureAnchor(rowRef).then((anchor) => {
      if (anchor) onContextMenu(anchor);
    });
  };

  return (
    <View
      ref={rowRef}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        borderRadius: 7,
        borderWidth: hl ? 1 : 0,
        borderColor: hl ? hl.borderColor : "transparent",
        backgroundColor: hl
          ? hl.backgroundColor
          : rowHovered || pinHovered
            ? tokens.interactionHighlight
            : pinned
              ? withAlpha(colors.accent, tokens.dark ? 0.08 : 0.06)
              : "transparent",
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${chatTitle}, ${statusText}`}
        onPress={onPress}
        onLongPress={compact ? openLongPressMenu : undefined}
        {...contextMenuProps(onContextMenu)}
        {...rowHoverProps}
        style={({ pressed }) => [
          {
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingLeft: 8,
            paddingRight: 4,
            paddingVertical: 7,
            borderRadius: 7,
            opacity: pressed ? 0.8 : 1,
          },
          noSelect,
        ]}
      >
        <StatusLamp lamp={lamp} label={statusText} tokens={tokens} />
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: ui(13),
            fontWeight: pinned || lamp.kind === "running" || lamp.attention ? "500" : "400",
            color: lamp.kind === "closed" ? colors.foregroundMuted : colors.foreground,
          }}
        >
          {chatTitle}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <Text style={{ fontSize: ui(11), fontWeight: lamp.kind === "running" || lamp.attention ? "500" : "400", color: statusTint }}>
            {statusText}
          </Text>
          {relTime ? (
            <Text style={{ fontSize: ui(11), color: tokens.foregroundExtraMuted }}>
              {relTime}
            </Text>
          ) : null}
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={pinLabel}
        accessibilityState={{ selected: pinned }}
        {...tooltip(pinLabel)}
        hitSlop={4}
        onPress={onTogglePin}
        {...pinHoverProps}
        style={({ pressed }) => [
          {
            width: 24,
            height: 24,
            marginRight: 4,
            borderRadius: 6,
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            backgroundColor: pressed || pinHovered ? colors.surface2 : "transparent",
            opacity: showPinButton ? 1 : 0.28,
          },
          noSelect,
        ]}
      >
        <Icon
          name={pinned && pinHovered ? "PinOff" : "Pin"}
          size={12}
          color={pinned ? colors.accent : pinHovered ? colors.foreground : colors.foregroundMuted}
        />
      </Pressable>
    </View>
  );
}

export function ExpandChatsRow({
  colors,
  label,
  expanded,
  onToggle,
}: {
  colors: Colors;
  label: string;
  expanded: boolean;
  onToggle(): void;
}) {
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onToggle}
      {...hoverProps}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 4,
          paddingVertical: 5,
          borderRadius: 6,
          backgroundColor: pressed ? colors.surface2 : hovered ? withAlpha(colors.surface2, 0.7) : "transparent",
        },
        noSelect,
      ]}
    >
      <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={12} color={colors.foregroundMuted} />
      <Text style={{ fontSize: ui(11), color: colors.foregroundMuted }}>{label}</Text>
    </Pressable>
  );
}
