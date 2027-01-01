import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { copyText, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dimensions, View, type LayoutChangeEvent, type LayoutRectangle } from "react-native";
import { DEFAULT_AUTO_RENAME, type Bot } from "../shared/bot";
import { displayTitle } from "../shared/chat";
import {
  CHAT_HIGHLIGHT_COLORS,
  setChatHighlight,
  type ChatHighlightColor,
  type DashboardFilter,
} from "../shared/dashboard";
import { chatRenameRpc, chatSuggestTitleRpc, MAX_CHAT_TITLE_CHARS } from "../shared/rpc";
import { AvatarTheme } from "./Avatar";
import { chatMenuEntries, RenameDialog } from "./BotDialogs";
import {
  archiveChatAction,
  copyChatTranscript,
  openInPaseoAction,
  resolveChatAutoRenameLabel,
  runAutoRenameChat,
  useBotListUi,
} from "./chat-actions";
import type { BotChat } from "./chat-directory";
import { BotDashboardCard, type BotCardReport } from "./dashboard/BotDashboardCard";
import { StateCard } from "./dashboard/DashboardPrimitives";
import { DashboardToolbar } from "./dashboard/DashboardToolbar";
import { useBotHost, useChatInvalidation, useHostResolver, useProviders, type LocalHost } from "./data";
import { useStrings } from "./i18n";
import { dashboardStrings } from "./i18n/dashboard";
import { surfaceStrings } from "./i18n/surface";
import { requestIntent } from "./intent";
import { nativeTokens, type NativeTokens } from "./native";
import { chatScreen, noteNavigation } from "./screen-navigation";
import { useTypeScale } from "./typography";
import { MenuProvider, useMenu, type MenuEntry } from "./ui/Menu";
import { useTooltipTheme } from "./ui/Tooltip";
import { useBotSettings } from "./useBotSettings";

const EMPTY_IDS: readonly string[] = [];

export function DashboardScreen(props: PluginScreenProps) {
  useTypeScale();
  const tokens = nativeTokens(props.theme.colors);
  return (
    <MenuProvider colors={props.theme.colors} compact={props.layout.compact}>
      <AvatarTheme dark={tokens.dark}>
        <DashboardContent {...props} tokens={tokens} />
      </AvatarTheme>
    </MenuProvider>
  );
}

function DashboardContent({
  theme,
  layout,
  host,
  navigation,
  openScreen,
  tokens,
}: PluginScreenProps & { tokens: NativeTokens }) {
  const { colors } = theme;
  useTooltipTheme(colors);
  const t = useStrings(dashboardStrings);
  const ts = useStrings(surfaceStrings);
  const toast = useToast();
  const menu = useMenu();
  const queryClient = useQueryClient();
  const localHost: LocalHost = useMemo(() => ({ id: host.id, label: host.label }), [host.id, host.label]);
  const resolveHost = useHostResolver(localHost);
  const localProviders = useProviders(useBotHost(null, localHost));
  const renameChat = useRpc(chatRenameRpc);
  const suggestTitle = useRpc(chatSuggestTitleRpc);

  const { settings, latest, commit } = useBotSettings();
  const { listUi, currentUi, updateUi } = useBotListUi(settings, latest, commit);
  useChatInvalidation();

  const [filter, setFilter] = useState<DashboardFilter>("all");
  const [showClosed, setShowClosed] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [containerWidth, setContainerWidth] = useState(() => Dimensions.get("window").width);
  const [reports, setReports] = useState<Record<string, BotCardReport>>({});
  const [renamingChat, setRenamingChat] = useState<{ bot: Bot; chat: BotChat } | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
  }, []);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = Math.floor(event.nativeEvent.layout.width);
    if (nextWidth > 0) setContainerWidth((prev) => (prev === nextWidth ? prev : nextWidth));
  }, []);

  const handleReport = useCallback((botId: string, next: BotCardReport | null) => {
    setReports((prev) => {
      const current = prev[botId];
      if (!next) {
        if (!current) return prev;
        const copy = { ...prev };
        delete copy[botId];
        return copy;
      }
      if (
        current &&
        current.loaded === next.loaded &&
        current.running === next.running &&
        current.attention === next.attention &&
        current.idle === next.idle &&
        current.closed === next.closed &&
        current.visible === next.visible
      ) {
        return prev;
      }
      return { ...prev, [botId]: next };
    });
  }, []);

  const pinnedByBot = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const pin of listUi.pinnedChats) {
      const list = map.get(pin.botId);
      if (list) list.push(pin.chatId);
      else map.set(pin.botId, [pin.chatId]);
    }
    return map;
  }, [listUi.pinnedChats]);

  const highlightByChat = useMemo(() => {
    const map = new Map<string, ChatHighlightColor>();
    for (const entry of listUi.chatHighlights ?? []) {
      map.set(entry.chatId, entry.color);
    }
    return map;
  }, [listUi.chatHighlights]);

  const handleTogglePinChat = useCallback(
    (botId: string, chatId: string) => {
      updateUi((current) => {
        const exists = current.pinnedChats.some((pin) => pin.botId === botId && pin.chatId === chatId);
        return {
          ...current,
          pinnedChats: exists
            ? current.pinnedChats.filter((pin) => !(pin.botId === botId && pin.chatId === chatId))
            : [{ botId, chatId }, ...current.pinnedChats],
        };
      });
    },
    [updateUi],
  );

  const handleSetChatHighlight = useCallback(
    (botId: string, chatId: string, color: ChatHighlightColor | null) => {
      updateUi((current) => ({
        ...current,
        chatHighlights: setChatHighlight(current.chatHighlights ?? [], botId, chatId, color),
      }));
    },
    [updateUi],
  );

  const handleRefresh = useCallback(() => {
    if (refreshing) return;
    setRefreshing(true);
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats"] }),
      queryClient.invalidateQueries({ queryKey: ["paseo-bots", "providers"] }),
    ]).finally(() => {
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null;
        setRefreshing(false);
      }, 300);
    });
  }, [queryClient, refreshing]);

  const openChatRoute = useCallback(
    (input: { botId: string; chatId: string | null; title: string }) => {
      noteNavigation();
      openScreen(chatScreen({ botId: input.botId, chatId: input.chatId }, input.title));
    },
    [openScreen],
  );

  const openBotSettingsRoute = useCallback(
    (bot: Bot) => {
      noteNavigation();
      openScreen({
        screenId: "bot-settings",
        params: { botId: bot.id, title: ts("surface.botSettingsTitle", { name: bot.name }) },
      });
    },
    [openScreen, ts],
  );

  const openNewBotRoute = useCallback(() => {
    requestIntent({ kind: "new-bot" });
    noteNavigation();
    openScreen({ screenId: "bots" });
  }, [openScreen]);

  const highlightOptions = useMemo(
    () =>
      CHAT_HIGHLIGHT_COLORS.map((preset) => ({
        id: preset.id,
        label: t(`menu.colors.${preset.id}`),
        color: preset.color,
      })),
    [t],
  );

  const openChatMenu = useCallback(
    (bot: Bot, chat: BotChat, anchor: LayoutRectangle, pinned: boolean) => {
      const botHost = resolveHost(bot.hostId);
      const copy = (value: string, message: string) =>
        void copyText(value)
          .then(() => toast.show(message, { variant: "success" }))
          .catch(() => toast.error(t("menu.copyFailed")));
      const openInPaseo = openInPaseoAction(navigation, botHost, chat.id);

      const baseEntries = chatMenuEntries({
        pinned,
        onCopyPath: () => (chat.cwd ? copy(chat.cwd, ts("surface.pathCopied")) : toast.error(ts("surface.pathUnavailable"))),
        onCopyId: () => copy(chat.id, ts("surface.chatIdCopied")),
        onCopyTranscript: () => copyChatTranscript({ bot, chat, botHost, toast }),
        onTogglePin: () => handleTogglePinChat(bot.id, chat.id),
        onRename: botHost.isLocal ? () => setRenamingChat({ bot, chat }) : undefined,
        autoRenameLabel: resolveChatAutoRenameLabel({ bot, botHost, latest, localProviders: localProviders.data }),
        onAutoRename: botHost.isLocal
          ? () => runAutoRenameChat({ bot, chat, botHost, suggestTitle, renameChat, queryClient, toast })
          : undefined,
        move: null,
        onOpenInPaseo: openInPaseo,
        onArchive: () =>
          archiveChatAction({
            bot,
            botHost,
            localHostId: localHost.id,
            chatId: chat.id,
            queryClient,
            currentUi,
            updateUi,
            onTransition: () => {},
            toast,
          }),
      });

      const insertAt = Math.max(0, baseEntries.length - (openInPaseo ? 2 : 1));
      const entries: MenuEntry[] = [
        ...baseEntries.slice(0, insertAt),
        { kind: "separator" },
        {
          kind: "swatches",
          label: t("menu.highlight"),
          icon: "Palette",
          value: highlightByChat.get(chat.id) ?? null,
          options: highlightOptions,
          clearLabel: t("menu.clearHighlight"),
          onChoose: (color) => handleSetChatHighlight(bot.id, chat.id, color as ChatHighlightColor | null),
        },
        { kind: "separator" },
        ...baseEntries.slice(insertAt),
      ];

      menu.open({
        anchor,
        align: "start",
        width: 260,
        title: ts("menus.chatActions"),
        entries,
      });
    },
    [
      resolveHost,
      toast,
      t,
      ts,
      menu,
      handleTogglePinChat,
      handleSetChatHighlight,
      highlightByChat,
      highlightOptions,
      latest,
      localProviders.data,
      suggestTitle,
      renameChat,
      queryClient,
      navigation,
      localHost.id,
      currentUi,
      updateUi,
    ],
  );

  const bots = useMemo(
    () => (settings.status === "ready" ? settings.values.bots.filter((bot) => !bot.archived) : []),
    [settings],
  );

  const summary = useMemo(() => {
    let running = 0;
    let attention = 0;
    let idle = 0;
    let closed = 0;
    let visibleBots = 0;
    let loadedBots = 0;
    for (const bot of bots) {
      const report = reports[bot.id];
      if (!report) continue;
      if (report.loaded) loadedBots += 1;
      running += report.running;
      attention += report.attention;
      idle += report.idle;
      closed += report.closed;
      if (report.visible > 0) visibleBots += 1;
    }
    return { running, attention, idle, closed, visibleBots, loadedBots };
  }, [bots, reports]);

  const pad = layout.compact ? 12 : 20;
  const gap = 12;
  const innerWidth = Math.max(240, containerWidth - pad * 2);
  const columns = layout.compact || innerWidth < 640 ? 1 : innerWidth < 1000 ? 2 : innerWidth < 1380 ? 3 : 4;
  const cardWidth = columns === 1 ? undefined : Math.floor((innerWidth - gap * (columns - 1)) / columns);
  const allLoaded = bots.length > 0 && summary.loadedBots === bots.length;
  const emptyFiltered = filter !== "all" && allLoaded && summary.visibleBots === 0;
  const persistedAutoRename =
    (settings.status === "ready" ? settings.values.autoRename : undefined) ?? DEFAULT_AUTO_RENAME;

  return (
    <View onLayout={handleLayout} style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <DashboardToolbar
        colors={colors}
        tokens={tokens}
        t={t}
        compact={layout.compact}
        botCount={bots.length}
        summary={summary}
        filter={filter}
        showClosed={showClosed}
        refreshing={refreshing}
        onFilterChange={setFilter}
        onToggleClosed={() => setShowClosed((prev) => !prev)}
        onRefresh={handleRefresh}
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: pad, paddingBottom: pad + 16, gap: 14 }}
        showsVerticalScrollIndicator={false}
      >
        {settings.status === "loading" ? (
          <StateCard
            colors={colors}
            icon="Loader"
            title={t("empty.loadingTitle")}
            description={t("empty.loadingDescription")}
          />
        ) : settings.status !== "ready" ? (
          <StateCard
            colors={colors}
            icon="AlertCircle"
            title={t("empty.errorTitle")}
            description={settings.error}
            action={{ label: t("empty.retry"), onPress: () => void settings.reload() }}
          />
        ) : bots.length === 0 ? (
          <StateCard
            colors={colors}
            icon="Bot"
            title={t("empty.noBotsTitle")}
            description={t("empty.noBotsDescription")}
            action={{ label: t("empty.newBot"), onPress: openNewBotRoute }}
          />
        ) : (
          <View style={{ gap: 14 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap, alignItems: "flex-start" }}>
              {bots.map((bot) => (
                <BotDashboardCard
                  key={bot.id}
                  bot={bot}
                  localHost={localHost}
                  colors={colors}
                  tokens={tokens}
                  t={t}
                  compact={layout.compact}
                  cardWidth={cardWidth}
                  filter={filter}
                  showClosed={showClosed}
                  pinnedChatIds={pinnedByBot.get(bot.id) ?? EMPTY_IDS}
                  highlightByChat={highlightByChat}
                  onOpenChat={openChatRoute}
                  onOpenBotSettings={() => openBotSettingsRoute(bot)}
                  onTogglePinChat={handleTogglePinChat}
                  onChatContextMenu={openChatMenu}
                  onReport={handleReport}
                />
              ))}
            </View>
            {emptyFiltered ? (
              <StateCard
                colors={colors}
                icon="CheckCircle2"
                title={
                  filter === "running"
                    ? t("empty.noRunningTitle")
                    : filter === "attention"
                      ? t("empty.noAttentionTitle")
                      : t("empty.noIdleTitle")
                }
                description={t("empty.filteredDescription")}
                action={{ label: t("empty.showAll"), onPress: () => setFilter("all") }}
              />
            ) : null}
          </View>
        )}
      </ScrollView>

      {renamingChat ? (
        <RenameDialog
          colors={colors}
          title={ts("surface.renameChat")}
          initialValue={displayTitle(renamingChat.chat.title)}
          placeholder={ts("surface.chatTitlePlaceholder")}
          maxLength={MAX_CHAT_TITLE_CHARS}
          onSuggest={async (override) => {
            const { title } = await suggestTitle({
              agentId: renamingChat.chat.id,
              ...(override ? { autoRename: override } : {}),
            });
            return title;
          }}
          autoRename={{
            localHost,
            bot: renamingChat.bot,
            value: persistedAutoRename,
            onSave: (value) => commit((values) => ({ ...values, autoRename: value })),
          }}
          onClose={() => setRenamingChat(null)}
          onSubmit={async (title) => {
            await renameChat({ agentId: renamingChat.chat.id, title });
            await queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats"] });
          }}
        />
      ) : null}
    </View>
  );
}
