import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useRef } from "react";
import { Pressable, View, type LayoutRectangle } from "react-native";
import type { Bot, BotListUi } from "../shared/bot";
import { displayTitle } from "../shared/chat";
import type { TeamTab } from "../shared/groups";
import { aggregateBuckets, chatBucket, orderChats } from "../shared/sidebar";
import { Avatar } from "./Avatar";
import { ChatStatusSlot, StatusBadge, type MenuSource, type Selection } from "./BotSidebar";
import { useBotChats, useBotHost, type LocalHost } from "./data";
import { useOpenLibrary } from "./navigation";
import { nativeTokens, useHover, type NativeTokens } from "./native";
import { contextMenuProps, measureAnchor, useMenu, type MenuEntry } from "./ui/Menu";
import { tooltip } from "./ui/Tooltip";
import { useStrings } from "./i18n";
import { surfaceStrings } from "./i18n/surface";

type Colors = PluginTheme["colors"];

export interface BotRailProps {
  colors: Colors;
  bots: readonly Bot[];
  openTab: TeamTab | null;
  selection: Selection | null;
  ui: BotListUi;
  active?: boolean;
  localHost: LocalHost;
  touch: boolean;
  bottomInset: number;
  onExpand(): void;
  onSelect(selection: Selection): void;
  onNewBot(): void;
  onTeamMap(): void;
  onBotMenu(bot: Bot, anchor: LayoutRectangle, source: MenuSource): void;
}

/** Compact ~56pt rail keeping bot avatars, live status badges, and quick chat switching visible when collapsed. */
export function BotRail({
  colors,
  bots,
  openTab,
  selection,
  ui: listUi,
  active = true,
  localHost,
  touch,
  bottomInset,
  onExpand,
  onSelect,
  onNewBot,
  onTeamMap,
  onBotMenu,
}: BotRailProps) {
  const t = useStrings(surfaceStrings);
  const tokens = nativeTokens(colors);
  const openLibrary = useOpenLibrary();
  const available = openTab?.bots ?? bots;
  const pinnedIds = new Set(listUi.pinnedChats.map((pin) => pin.chatId));

  return (
    <View
      testID="bots-mini-rail"
      style={{
        flex: 1,
        width: "100%",
        alignItems: "center",
        paddingBottom: bottomInset,
        backgroundColor: tokens.surfaceSidebar,
      }}
    >
      <View style={{ width: "100%", alignItems: "center", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <RailIconButton
          testID="bots-rail-expand"
          colors={colors}
          touch={touch}
          bordered
          icon="ChevronsRight"
          label={t("chat.showSidebar")}
          expanded={false}
          onPress={onExpand}
        />
      </View>

      <ScrollView
        testID="bots-rail-list"
        style={{ flex: 1, width: "100%" }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ alignItems: "center", paddingVertical: 8, gap: 6 }}
      >
        {available.map((bot) => (
          <RailBotButton
            key={bot.id}
            colors={colors}
            tokens={tokens}
            bot={bot}
            selected={selection?.botId === bot.id}
            selection={selection}
            ui={listUi}
            pinnedIds={pinnedIds}
            active={active}
            localHost={localHost}
            onSelect={onSelect}
            onBotMenu={onBotMenu}
          />
        ))}
      </ScrollView>

      <View style={{ width: "100%", alignItems: "center", paddingVertical: 8, gap: 4, borderTopWidth: 1, borderTopColor: colors.border }}>
        <RailIconButton colors={colors} touch={touch} icon="Plus" label={t("sidebar.newBot")} onPress={onNewBot} />
        <RailIconButton colors={colors} touch={touch} icon="Network" label={t("sidebar.teamMap")} onPress={onTeamMap} />
        <RailIconButton colors={colors} touch={touch} icon="Blocks" label={t("sidebar.library")} onPress={() => openLibrary()} />
      </View>
    </View>
  );
}

function RailBotButton({
  colors,
  tokens,
  bot,
  selected,
  selection,
  ui: listUi,
  pinnedIds,
  active = true,
  localHost,
  onSelect,
  onBotMenu,
}: {
  colors: Colors;
  tokens: NativeTokens;
  bot: Bot;
  selected: boolean;
  selection: Selection | null;
  ui: BotListUi;
  pinnedIds: ReadonlySet<string>;
  active?: boolean;
  localHost: LocalHost;
  onSelect(selection: Selection): void;
  onBotMenu(bot: Bot, anchor: LayoutRectangle, source: MenuSource): void;
}) {
  const t = useStrings(surfaceStrings);
  const menu = useMenu();
  const btnRef = useRef<View>(null);
  const { hovered, hoverProps } = useHover();
  const host = useBotHost(bot.hostId, localHost);
  const chats = useBotChats(host, bot, active);
  const allChats = chats.data ?? [];
  const byId = new Map(allChats.map((chat) => [chat.id, chat]));
  const pinnedForBot = listUi.pinnedChats
    .filter((pin) => pin.botId === bot.id)
    .map((pin) => byId.get(pin.chatId))
    .filter((chat): chat is NonNullable<typeof chat> => !!chat);
  const unpinned = allChats.filter((chat) => !pinnedIds.has(chat.id));
  const orderedChats = [
    ...pinnedForBot,
    ...orderChats(unpinned, listUi.chatSort, listUi.chatOrder[bot.id]),
  ];
  const bucket = aggregateBuckets(allChats.map(chatBucket));
  const hasPinned = pinnedForBot.length > 0;
  const label = bucket !== "done"
    ? `${bot.name} · ${t(`sidebar.status.${bucket}`)}`
    : hasPinned
      ? `${bot.name} · ${t("sidebar.pinned")}`
      : bot.name;
  const backdrop = selected ? tokens.surfaceSidebarSelected : hovered ? colors.surface1 : tokens.surfaceSidebar;

  const openMenu = () => {
    void measureAnchor(btnRef).then((rect) => {
      if (!rect) return;
      const entries: MenuEntry[] = [
        {
          kind: "header",
          label: bot.name,
          subtitle: bot.title || (host.online ? undefined : host.label),
          leading: <Avatar avatar={bot.avatar} size={22} />,
        },
        {
          label: t("sidebar.newChat"),
          icon: "Plus",
          onSelect: () => onSelect({ botId: bot.id, chatId: null }),
        },
      ];
      if (orderedChats.length > 0) {
        entries.push({ kind: "separator" });
        entries.push(
          ...orderedChats.map((chat): MenuEntry => ({
            label: displayTitle(chat.title),
            leading: <ChatStatusSlot colors={colors} tokens={tokens} bucket={chatBucket(chat)} />,
            selected: selection?.botId === bot.id && selection?.chatId === chat.id,
            trailing: pinnedIds.has(chat.id) ? t("sidebar.pinned") : undefined,
            onSelect: () => onSelect({ botId: bot.id, chatId: chat.id }),
          })),
        );
      }
      menu.open({
        anchor: { x: rect.x + rect.width + 6, y: rect.y - 4, width: 0, height: 0 },
        align: "start",
        width: 264,
        maxHeight: 420,
        title: bot.name,
        entries,
      });
    });
  };

  return (
    <Pressable
      ref={btnRef}
      testID={`rail-bot-${bot.id}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      {...tooltip(label, "bottom")}
      onPress={openMenu}
      onLongPress={() => void measureAnchor(btnRef).then((anchor) => anchor && onBotMenu(bot, anchor, "context"))}
      {...contextMenuProps((anchor) => onBotMenu(bot, anchor, "context"))}
      {...hoverProps}
      style={({ pressed }) => ({
        position: "relative",
        width: 44,
        height: 44,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? colors.surface2 : backdrop,
        opacity: bot.archived ? 0.6 : 1,
      })}
    >
      {selected ? (
        <View
          style={{
            position: "absolute",
            left: -5,
            top: 10,
            bottom: 10,
            width: 3,
            borderRadius: 2,
            backgroundColor: colors.foreground,
          }}
        />
      ) : null}
      <View style={{ position: "relative", width: 28, height: 28 }}>
        <Avatar avatar={bot.avatar} size={28} />
        {bucket !== "done" ? (
          <StatusBadge colors={colors} tokens={tokens} bucket={bucket} backdrop={backdrop} />
        ) : hasPinned ? (
          <View
            style={{
              position: "absolute",
              right: -3,
              bottom: -3,
              width: 14,
              height: 14,
              borderRadius: 7,
              backgroundColor: colors.surface2,
              borderWidth: 1.5,
              borderColor: backdrop,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="Pin" size={9} color={colors.foregroundMuted} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function RailIconButton({
  testID,
  colors,
  touch,
  bordered,
  icon,
  label,
  expanded,
  onPress,
}: {
  testID?: string;
  colors: Colors;
  touch: boolean;
  bordered?: boolean;
  icon: string;
  label: string;
  expanded?: boolean;
  onPress(): void;
}) {
  const { hovered, hoverProps } = useHover();
  const tokens = nativeTokens(colors);
  const size = touch ? 40 : 32;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      {...tooltip(label, "bottom")}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: 8,
        borderWidth: bordered ? 1 : 0,
        borderColor: bordered ? (hovered || pressed ? tokens.borderAccent : colors.border) : "transparent",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? colors.surface2 : hovered ? colors.surface1 : "transparent",
      })}
    >
      <Icon name={icon} size={touch ? 18 : 16} color={hovered ? colors.foreground : colors.foregroundMuted} />
    </Pressable>
  );
}
