import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { copyText, Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Dimensions, Easing, Platform, Pressable, Text, View, type LayoutChangeEvent, type LayoutRectangle } from "react-native";
import { DEFAULT_AUTO_RENAME, DEFAULT_BOT_LIST_UI, defaultModel, type Bot, type BotListUi } from "../shared/bot";
import { autoRenameModelLabel, displayTitle } from "../shared/chat";
import {
  classifyDashboardLamp,
  delegationLinkKey,
  matchesDashboardFilter,
  sortDashboardChats,
  TASK_HIGHLIGHT_COLORS,
  taskHighlightStyle,
  type DashboardFilter,
  type DashboardLampInfo,
  type TaskHighlightColor,
} from "../shared/dashboard";
import { chatRenameRpc, chatSuggestTitleRpc, MAX_CHAT_TITLE_CHARS } from "../shared/rpc";
import { chatTranscript } from "../shared/transcript";
import { Avatar, AvatarTheme } from "./Avatar";
import { chatMenuEntries, RenameDialog } from "./BotDialogs";
import { archiveBotChat } from "./chat-archive";
import type { BotChat } from "./chat-directory";
import { useDelegatedSubChats, type DelegatedSubChat } from "./dashboard-delegations";
import {
  useBotChats,
  useBotHost,
  useChatInvalidation,
  useHostResolver,
  useProviders,
  type LocalHost,
} from "./data";
import { useStrings } from "./i18n";
import { dashboardStrings } from "./i18n/dashboard";
import { surfaceStrings } from "./i18n/surface";
import { requestIntent } from "./intent";
import { errorText, nativeTokens, useHover, withAlpha, type NativeTokens } from "./native";
import { chatScreen, noteNavigation } from "./screen-navigation";
import { ui, useTypeScale } from "./typography";
import { contextMenuProps, measureAnchor, MenuProvider, useMenu, type MenuEntry } from "./ui/Menu";
import { tooltip, useTooltipTheme } from "./ui/Tooltip";
import { useBotSettings } from "./useBotSettings";
import { fullTimeline } from "./useChat";

type Colors = PluginTheme["colors"];
type DashboardTranslator = ReturnType<typeof useStrings<typeof dashboardStrings.resources.en>>;

const MAX_CHATS_PER_CARD = 6;
const EMPTY_IDS: readonly string[] = [];
const EMPTY_DELEGATED: readonly DelegatedSubChat[] = [];
const noSelect = { userSelect: "none" } as object;

interface BotCardReport {
  loaded: boolean;
  running: number;
  attention: number;
  idle: number;
  closed: number;
  visible: number;
}

function lampColor(lamp: DashboardLampInfo, tokens: NativeTokens): string {
  switch (lamp.kind) {
    case "permission":
      return tokens.statusDotWarning;
    case "error":
      return tokens.statusDotDanger;
    case "running":
      return tokens.statusDotRunning;
    case "idle":
      return tokens.statusDotSuccess;
    case "closed":
      return tokens.foregroundExtraMuted;
  }
}

function lampLabel(lamp: DashboardLampInfo, t: DashboardTranslator): string {
  switch (lamp.kind) {
    case "permission":
      return t("lamp.permission");
    case "error":
      return t("lamp.error");
    case "running":
      return lamp.initializing ? t("lamp.starting") : t("lamp.running");
    case "closed":
      return t("lamp.closed");
    case "idle":
      return lamp.attention ? t("lamp.review") : t("lamp.idle");
  }
}

function delegatedStatusLabel(child: DelegatedSubChat, t: DashboardTranslator): string {
  switch (child.statusKind) {
    case "permission":
      return t("lamp.permission");
    case "error":
      return t("lamp.error");
    case "running":
      return child.initializing ? t("lamp.starting") : t("lamp.running");
    case "closed":
      return t("lamp.closed");
    case "idle":
      return t("lamp.delegatedDone");
  }
}

function formatRelativeTime(iso: string | null | undefined, t: DashboardTranslator): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return t("time.justNow");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t("time.minutesAgo", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("time.hoursAgo", { count: hours });
  const days = Math.round(hours / 24);
  if (days < 30) return t("time.daysAgo", { count: days });
  const date = new Date(then);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day}`;
}

// ------------------------------------------------------------------ shared pulse clock

const PULSE_PERIOD_MS = 1600;
const pulseProgress = new Animated.Value(0);
let pulseUsers = 0;
let pulseLoop: Animated.CompositeAnimation | null = null;

function usePulseClock(): Animated.Value {
  useEffect(() => {
    pulseUsers += 1;
    if (!pulseLoop) {
      pulseProgress.setValue(0);
      pulseLoop = Animated.loop(
        Animated.timing(pulseProgress, {
          toValue: 1,
          duration: PULSE_PERIOD_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== "web",
        }),
      );
      pulseLoop.start();
    }
    return () => {
      pulseUsers -= 1;
      if (pulseUsers === 0 && pulseLoop) {
        pulseLoop.stop();
        pulseLoop = null;
      }
    };
  }, []);
  return pulseProgress;
}

function StatusLamp({ lamp, label, tokens }: { lamp: DashboardLampInfo; label: string; tokens: NativeTokens }) {
  const color = lampColor(lamp, tokens);
  if (lamp.kind === "running") {
    return <PulsingLamp color={color} label={label} />;
  }
  const dimmed = lamp.kind === "idle" && !lamp.attention;
  return (
    <View
      accessibilityLabel={label}
      style={{ width: 14, height: 14, alignItems: "center", justifyContent: "center", flexShrink: 0 }}
    >
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 3.5,
          backgroundColor: color,
          opacity: lamp.kind === "closed" ? 0.55 : dimmed ? 0.85 : 1,
        }}
      />
    </View>
  );
}

function PulsingLamp({ color, label }: { color: string; label: string }) {
  const progress = usePulseClock();
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.9] });
  const opacity = progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.55, 0.15, 0] });
  return (
    <View
      accessibilityLabel={label}
      style={{ width: 14, height: 14, alignItems: "center", justifyContent: "center", flexShrink: 0 }}
    >
      <Animated.View
        style={{
          position: "absolute",
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: color,
          opacity,
          transform: [{ scale }],
        }}
      />
      <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: color }} />
    </View>
  );
}

// ------------------------------------------------------------------ main screen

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
  useChatInvalidation();

  const [filter, setFilter] = useState<DashboardFilter>("all");
  const [showSubTasks, setShowSubTasks] = useState(false);
  const [showClosed, setShowClosed] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [containerWidth, setContainerWidth] = useState(() => Dimensions.get("window").width);
  const [reports, setReports] = useState<Record<string, BotCardReport>>({});
  const [uiOverride, setUiOverride] = useState<BotListUi | null>(null);
  const [renamingChat, setRenamingChat] = useState<{ bot: Bot; chat: BotChat } | null>(null);

  const uiOverrideRef = useRef<BotListUi | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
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

  const savedUi: BotListUi =
    settings.status === "ready" ? { ...DEFAULT_BOT_LIST_UI, ...settings.values.ui } : DEFAULT_BOT_LIST_UI;
  const listUi = uiOverride ?? savedUi;

  const updateUi = useCallback(
    (mutate: (current: BotListUi) => BotListUi) => {
      const base =
        uiOverrideRef.current ??
        (latest.current.status === "ready"
          ? { ...DEFAULT_BOT_LIST_UI, ...latest.current.values.ui }
          : DEFAULT_BOT_LIST_UI);
      const optimistic = mutate(base);
      uiOverrideRef.current = optimistic;
      setUiOverride(optimistic);
      void commit((values) => ({
        ...values,
        ui: mutate({ ...DEFAULT_BOT_LIST_UI, ...values.ui }),
      })).finally(() => {
        if (uiOverrideRef.current === optimistic) {
          uiOverrideRef.current = null;
          setUiOverride(null);
        }
      });
    },
    [commit, latest],
  );

  const pinnedByBot = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const pin of listUi.pinnedChats) {
      const list = map.get(pin.botId);
      if (list) list.push(pin.chatId);
      else map.set(pin.botId, [pin.chatId]);
    }
    return map;
  }, [listUi.pinnedChats]);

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

  const handleSetTaskHighlight = useCallback(
    (chatId: string, color: TaskHighlightColor | null) => {
      updateUi((current) => {
        const next = { ...current.chatHighlights };
        if (color) next[chatId] = color;
        else delete next[chatId];
        return { ...current, chatHighlights: next };
      });
    },
    [updateUi],
  );

  const dismissedDelegationSet = useMemo(() => new Set(listUi.dismissedDelegations), [listUi.dismissedDelegations]);

  const handleDismissDelegations = useCallback(
    (pairs: readonly { parentChatId: string; childChatId: string }[]) => {
      if (pairs.length === 0) return;
      const keysToAdd = pairs.map((pair) => delegationLinkKey(pair.parentChatId, pair.childChatId));
      updateUi((current) => {
        const set = new Set(current.dismissedDelegations);
        for (const key of keysToAdd) set.add(key);
        return { ...current, dismissedDelegations: [...set] };
      });
      toast.show(
        pairs.length > 1 ? t("menu.unlinkedCount", { count: pairs.length }) : t("menu.unlinked"),
        { variant: "success" },
      );
    },
    [updateUi, toast, t],
  );

  const handleRefresh = useCallback(() => {
    if (refreshing) return;
    setRefreshing(true);
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats"] }),
      queryClient.invalidateQueries({ queryKey: ["paseo-bots", "dashboard-delegation-links"] }),
      queryClient.invalidateQueries({ queryKey: ["paseo-bots", "providers"] }),
    ]).finally(() => {
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null;
        setRefreshing(false);
      }, 300);
    });
  }, [queryClient, refreshing]);

  const openChatRoute = useCallback(
    (input: { botId: string | null; chatId: string | null; title: string; hostId?: string }) => {
      if (!input.botId) {
        if (input.chatId && navigation?.openAgent) {
          navigation.openAgent({ agentId: input.chatId, serverId: input.hostId ?? localHost.id });
        }
        return;
      }
      noteNavigation();
      openScreen(chatScreen({ botId: input.botId, chatId: input.chatId }, input.title));
    },
    [navigation, openScreen, localHost.id],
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
      TASK_HIGHLIGHT_COLORS.map((preset) => ({
        id: preset.id,
        label: t(`menu.colors.${preset.id}`),
        color: preset.color,
      })),
    [t],
  );

  const openChatMenu = useCallback(
    (bot: Bot, chat: BotChat, anchor: LayoutRectangle, pinned: boolean, delegatedChildren: readonly DelegatedSubChat[]) => {
      const botHost = resolveHost(bot.hostId);
      const copy = (value: string, message: string) =>
        void copyText(value)
          .then(() => toast.show(message, { variant: "success" }))
          .catch(() => toast.error(t("menu.copyFailed")));
      const openAgent = navigation?.openAgent;

      const baseEntries = chatMenuEntries({
        pinned,
        onCopyPath: () => (chat.cwd ? copy(chat.cwd, ts("surface.pathCopied")) : toast.error(ts("surface.pathUnavailable"))),
        onCopyId: () => copy(chat.id, ts("surface.chatIdCopied")),
        onCopyTranscript: async () => {
          if (!botHost.api) {
            toast.error(ts("surface.hostNotConnected"));
            return;
          }
          try {
            const entries = await fullTimeline(botHost.api, chat.id);
            await copyText(chatTranscript({ title: displayTitle(chat.title), botName: bot.name, entries, exportedAt: new Date() }));
            toast.show(ts("surface.transcriptCopied"), { variant: "success" });
          } catch (error) {
            toast.error(ts("surface.transcriptError", { error: errorText(error) }));
          }
        },
        onTogglePin: () => handleTogglePinChat(bot.id, chat.id),
        onRename: botHost.isLocal ? () => setRenamingChat({ bot, chat }) : undefined,
        autoRenameLabel: botHost.isLocal
          ? autoRenameModelLabel(
              (latest.current.status === "ready" ? latest.current.values.autoRename : undefined) ?? DEFAULT_AUTO_RENAME,
              localProviders.data,
              {
                bot,
                defaultLabel: ts("defaults.default"),
                botModelLabel: ts("autoRename.botModel"),
                formatBotModel: (model) => ts("autoRename.botModelValue", { model }),
              },
            )
          : undefined,
        onAutoRename: botHost.isLocal
          ? async () => {
              try {
                const { title } = await suggestTitle({ agentId: chat.id });
                await renameChat({ agentId: chat.id, title });
                await queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats", botHost.key, bot.id] });
                toast.show(ts("surface.autoRenamed", { title }), { variant: "success" });
              } catch (error) {
                toast.error(ts("surface.autoRenameError", { error: errorText(error) }));
              }
            }
          : undefined,
        move: null,
        onOpenInPaseo: openAgent && botHost.online ? () => openAgent({ agentId: chat.id, serverId: botHost.key }) : undefined,
        onArchive: () => {
          if (!botHost.api) {
            toast.error(ts("surface.hostNotConnected"));
            return;
          }
          archiveBotChat({
            api: botHost.api,
            hostKey: botHost.key,
            botId: bot.id,
            chatId: chat.id,
            queryClient,
            onTransition: () => {
              queryClient.setQueryData<BotChat[]>(
                ["paseo-bots", "chats", "dashboard-delegation-agents", localHost.id],
                (prev) => (prev ? prev.filter((item) => item.id !== chat.id) : prev),
              );
              void queryClient.invalidateQueries({ queryKey: ["paseo-bots", "dashboard-delegation-links"] });
            },
            unpin: pinned
              ? () => {
                  handleTogglePinChat(bot.id, chat.id);
                  return () => handleTogglePinChat(bot.id, chat.id);
                }
              : undefined,
            onBackgroundError: (error) => {
              toast.error(ts("surface.archiveError", { error: errorText(error) }));
            },
          });
        },
      });

      const highlightEntries: MenuEntry[] = [
        { kind: "separator" },
        {
          kind: "swatches",
          label: t("menu.highlight"),
          icon: "Palette",
          value: listUi.chatHighlights[chat.id] ?? null,
          options: highlightOptions,
          clearLabel: t("menu.clearHighlight"),
          onChoose: (color) => handleSetTaskHighlight(chat.id, color as TaskHighlightColor | null),
        },
        ...(delegatedChildren.length > 0
          ? [
              {
                label:
                  delegatedChildren.length > 1
                    ? t("menu.unlinkAllSubtasks", { count: delegatedChildren.length })
                    : t("menu.unlinkSubtask"),
                icon: "Unlink",
                onSelect: () =>
                  handleDismissDelegations(
                    delegatedChildren.map((child) => ({
                      parentChatId: chat.id,
                      childChatId: child.chat.id,
                    })),
                  ),
              } as MenuEntry,
            ]
          : []),
      ];

      // Place highlight & unlink cleanly above Open in Paseo / Archive.
      const insertAt = Math.max(0, baseEntries.length - (openAgent && botHost.online ? 2 : 1));
      const entries: MenuEntry[] = [
        ...baseEntries.slice(0, insertAt),
        ...highlightEntries,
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
      ts,
      t,
      navigation,
      handleTogglePinChat,
      latest,
      localProviders.data,
      suggestTitle,
      renameChat,
      queryClient,
      localHost.id,
      listUi.chatHighlights,
      highlightOptions,
      handleSetTaskHighlight,
      handleDismissDelegations,
      menu,
    ],
  );

  const openDelegatedChatMenu = useCallback(
    (child: DelegatedSubChat, anchor: LayoutRectangle) => {
      const childTitle = displayTitle(child.chat.title);
      menu.open({
        anchor,
        align: "start",
        width: 220,
        title: `${child.botName} · ${childTitle}`,
        entries: [
          {
            label: t("menu.unlink"),
            icon: "Unlink",
            destructive: true,
            onSelect: () =>
              handleDismissDelegations([{ parentChatId: child.parentChatId, childChatId: child.chat.id }]),
          },
          { kind: "separator" },
          {
            label: t("menu.openChat"),
            icon: "ExternalLink",
            onSelect: () =>
              openChatRoute({
                botId: child.botId,
                chatId: child.chat.id,
                title: childTitle,
                hostId: child.hostId,
              }),
          },
          {
            label: ts("menus.copyChatId"),
            icon: "Copy",
            onSelect: () =>
              void copyText(child.chat.id)
                .then(() => toast.show(ts("surface.chatIdCopied"), { variant: "success" }))
                .catch(() => toast.error(t("menu.copyFailed"))),
          },
        ],
      });
    },
    [menu, t, ts, handleDismissDelegations, openChatRoute, toast],
  );

  const bots = useMemo(
    () => (settings.status === "ready" ? settings.values.bots.filter((bot) => !bot.archived) : []),
    [settings],
  );

  const rawDelegatedByParent = useDelegatedSubChats(localHost, bots, t("card.collaborator"));

  const delegatedByParent = useMemo(() => {
    const filtered = new Map<string, DelegatedSubChat[]>();
    for (const [parentId, children] of rawDelegatedByParent) {
      const kept = children.filter((child) => {
        if (child.chat.archivedAt) return false;
        if (!showClosed && child.statusKind === "closed") return false;
        if (dismissedDelegationSet.has(delegationLinkKey(parentId, child.chat.id))) return false;
        return true;
      });
      if (kept.length > 0) filtered.set(parentId, kept);
    }
    return filtered;
  }, [rawDelegatedByParent, dismissedDelegationSet, showClosed]);

  const totalSubTasks = useMemo(() => {
    let count = 0;
    for (const list of delegatedByParent.values()) count += list.length;
    return count;
  }, [delegatedByParent]);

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
      <Toolbar
        colors={colors}
        tokens={tokens}
        t={t}
        compact={layout.compact}
        botCount={bots.length}
        summary={summary}
        subTaskCount={totalSubTasks}
        filter={filter}
        showSubTasks={showSubTasks}
        showClosed={showClosed}
        refreshing={refreshing}
        onFilterChange={setFilter}
        onToggleSubTasks={() => setShowSubTasks((prev) => !prev)}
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
                  showSubTasks={showSubTasks}
                  showClosed={showClosed}
                  pinnedChatIds={pinnedByBot.get(bot.id) ?? EMPTY_IDS}
                  chatHighlights={listUi.chatHighlights}
                  delegatedByParent={delegatedByParent}
                  onOpenChat={openChatRoute}
                  onOpenBotSettings={() => openBotSettingsRoute(bot)}
                  onTogglePinChat={handleTogglePinChat}
                  onChatContextMenu={openChatMenu}
                  onDelegatedContextMenu={openDelegatedChatMenu}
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

// ------------------------------------------------------------------ toolbar

interface ToolbarProps {
  colors: Colors;
  tokens: NativeTokens;
  t: DashboardTranslator;
  compact: boolean;
  botCount: number;
  summary: { running: number; attention: number; idle: number; closed: number };
  subTaskCount: number;
  filter: DashboardFilter;
  showSubTasks: boolean;
  showClosed: boolean;
  refreshing: boolean;
  onFilterChange(next: DashboardFilter): void;
  onToggleSubTasks(): void;
  onToggleClosed(): void;
  onRefresh(): void;
}

function Toolbar({
  colors,
  tokens,
  t,
  compact,
  botCount,
  summary,
  subTaskCount,
  filter,
  showSubTasks,
  showClosed,
  refreshing,
  onFilterChange,
  onToggleSubTasks,
  onToggleClosed,
  onRefresh,
}: ToolbarProps) {
  const filters: { id: DashboardFilter; label: string; count?: number; dotColor?: string }[] = [
    { id: "all", label: t("filters.all"), count: botCount },
    { id: "running", label: t("filters.running"), count: summary.running, dotColor: tokens.statusDotRunning },
    { id: "attention", label: t("filters.attention"), count: summary.attention, dotColor: tokens.statusDotWarning },
    { id: "idle", label: t("filters.idle"), count: summary.idle, dotColor: tokens.statusDotSuccess },
  ];

  const subTaskLabel =
    subTaskCount > 0
      ? showSubTasks
        ? t("toolbar.collapseSubtasksCount", { count: subTaskCount })
        : t("toolbar.expandSubtasksCount", { count: subTaskCount })
      : showSubTasks
        ? t("toolbar.collapseSubtasks")
        : t("toolbar.expandSubtasks");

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
          icon={showSubTasks ? "ChevronsDownUp" : "ChevronsUpDown"}
          label={subTaskLabel}
          active={showSubTasks}
          onPress={onToggleSubTasks}
        />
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

// ------------------------------------------------------------------ bot card

interface BotDashboardCardProps {
  bot: Bot;
  localHost: LocalHost;
  colors: Colors;
  tokens: NativeTokens;
  t: DashboardTranslator;
  compact: boolean;
  cardWidth: number | undefined;
  filter: DashboardFilter;
  showSubTasks: boolean;
  showClosed: boolean;
  pinnedChatIds: readonly string[];
  chatHighlights: Readonly<Record<string, TaskHighlightColor>>;
  delegatedByParent: ReadonlyMap<string, DelegatedSubChat[]>;
  onOpenChat(input: { botId: string | null; chatId: string | null; title: string; hostId?: string }): void;
  onOpenBotSettings(): void;
  onTogglePinChat(botId: string, chatId: string): void;
  onChatContextMenu(
    bot: Bot,
    chat: BotChat,
    anchor: LayoutRectangle,
    pinned: boolean,
    delegatedChildren: readonly DelegatedSubChat[],
  ): void;
  onDelegatedContextMenu(child: DelegatedSubChat, anchor: LayoutRectangle): void;
  onReport(botId: string, report: BotCardReport | null): void;
}

function BotDashboardCard({
  bot,
  localHost,
  colors,
  tokens,
  t,
  compact,
  cardWidth,
  filter,
  showSubTasks,
  showClosed,
  pinnedChatIds,
  chatHighlights,
  delegatedByParent,
  onOpenChat,
  onOpenBotSettings,
  onTogglePinChat,
  onChatContextMenu,
  onDelegatedContextMenu,
  onReport,
}: BotDashboardCardProps) {
  const host = useBotHost(bot.hostId, localHost);
  const providers = useProviders(host);
  const chats = useBotChats(host, bot);
  const [expanded, setExpanded] = useState(false);

  const sorted = useMemo(
    () => sortDashboardChats(chats.data ?? [], pinnedChatIds),
    [chats.data, pinnedChatIds],
  );

  const stats = useMemo(() => {
    let running = 0;
    let attention = 0;
    let idle = 0;
    let closed = 0;
    for (const item of sorted) {
      if (item.lamp.kind === "running") running += 1;
      else if (item.lamp.kind === "permission" || item.lamp.kind === "error") attention += 1;
      else if (item.lamp.kind === "idle") idle += 1;
      else if (item.lamp.kind === "closed") closed += 1;
    }
    return { running, attention, idle, closed };
  }, [sorted]);

  const visible = useMemo(
    () => sorted.filter((item) => matchesDashboardFilter(item.lamp, filter, showClosed)),
    [sorted, filter, showClosed],
  );

  const loaded = !host.online || !chats.isLoading;

  useEffect(() => {
    onReport(bot.id, {
      loaded,
      running: stats.running,
      attention: stats.attention,
      idle: stats.idle,
      closed: stats.closed,
      visible: visible.length,
    });
  }, [bot.id, loaded, stats.running, stats.attention, stats.idle, stats.closed, visible.length, onReport]);

  useEffect(() => {
    return () => onReport(bot.id, null);
  }, [bot.id, onReport]);

  const meta = useMemo(() => {
    const providerEntry = providers.data?.find((entry) => entry.provider === bot.provider);
    const providerLabel = providerEntry?.label ?? (bot.provider || t("card.noProvider"));
    const models = (providerEntry?.models ?? []).filter((model) => model.isSelectable !== false);
    const fallback = defaultModel(models);
    const explicitModel = bot.model ? models.find((model) => model.id === bot.model) : undefined;
    const effectiveModel = explicitModel ?? fallback?.model;

    let providerModelText: string;
    if (bot.model) {
      const modelLabel = explicitModel?.label ?? bot.model;
      providerModelText = modelLabel.toLowerCase().includes(providerLabel.toLowerCase())
        ? modelLabel
        : `${providerLabel} · ${modelLabel}`;
    } else if (fallback) {
      const defaultName = fallback.model.label ?? fallback.model.id;
      providerModelText = defaultName.toLowerCase().includes(providerLabel.toLowerCase())
        ? t("card.defaultModelShort", { model: defaultName })
        : t("card.defaultModel", { provider: providerLabel, model: defaultName });
    } else {
      providerModelText = bot.provider ? `${providerLabel} · ${t("card.defaultTag")}` : providerLabel;
    }

    const thinkingLabel = bot.thinkingOptionId
      ? (effectiveModel?.thinkingOptions?.find((opt) => opt.id === bot.thinkingOptionId)?.label ?? bot.thinkingOptionId)
      : null;

    const modes = providerEntry?.modes ?? [];
    let permissionText: string;
    if (bot.modeId) {
      const explicitMode = modes.find((mode) => mode.id === bot.modeId);
      permissionText = t("card.permission", { label: explicitMode?.label ?? bot.modeId });
    } else if (providerEntry?.defaultModeId) {
      const defaultMode = modes.find((mode) => mode.id === providerEntry.defaultModeId);
      permissionText = t("card.permissionDefaultNamed", { label: defaultMode?.label ?? providerEntry.defaultModeId });
    } else {
      permissionText = t("card.permissionDefault");
    }

    return { providerModelText, thinkingLabel, permissionText };
  }, [providers.data, bot.provider, bot.model, bot.thinkingOptionId, bot.modeId, t]);

  if (filter !== "all" && loaded && visible.length === 0) {
    return null;
  }

  const shownChats = expanded ? visible : visible.slice(0, MAX_CHATS_PER_CARD);
  const hiddenCount = visible.length - shownChats.length;
  const hiddenClosedCount = filter === "all" && !showClosed ? stats.closed : 0;

  const openLatestOrNew = () => {
    const first = sorted[0]?.chat;
    if (first) {
      onOpenChat({ botId: bot.id, chatId: first.id, title: displayTitle(first.title), hostId: host.key });
    } else {
      onOpenChat({ botId: bot.id, chatId: null, title: bot.name, hostId: host.key });
    }
  };

  const hasUrgent = stats.attention > 0;
  const hasRunning = stats.running > 0;
  const cardBorder = hasUrgent
    ? withAlpha(tokens.statusDotWarning, tokens.dark ? 0.45 : 0.4)
    : hasRunning
      ? withAlpha(tokens.statusDotRunning, tokens.dark ? 0.4 : 0.35)
      : colors.border;

  return (
    <View
      style={{
        width: cardWidth ?? "100%",
        backgroundColor: colors.surface1,
        borderWidth: 1,
        borderColor: cardBorder,
        borderRadius: 12,
        overflow: "hidden",
      }}
    >
      <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("card.openBot", { name: bot.name })}
            onPress={openLatestOrNew}
            style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 }}
          >
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: withAlpha(colors.foreground, tokens.dark ? 0.1 : 0.08),
                backgroundColor: tokens.dark ? withAlpha(colors.surface2, 0.78) : colors.surface2,
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Avatar avatar={bot.avatar} size={34} dark={tokens.dark} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={{ flexShrink: 1, fontSize: ui(14), fontWeight: "600", color: colors.foreground }}
                >
                  {bot.name}
                </Text>
                {!host.isLocal ? (
                  <View style={{ paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, backgroundColor: colors.surface2 }}>
                    <Text numberOfLines={1} style={{ fontSize: ui(10), color: colors.foregroundMuted }}>
                      {host.label}
                    </Text>
                  </View>
                ) : null}
              </View>
              {bot.title.trim() ? (
                <Text numberOfLines={1} ellipsizeMode="tail" style={{ fontSize: ui(11), color: colors.foregroundMuted }}>
                  {bot.title.trim()}
                </Text>
              ) : null}
            </View>
          </Pressable>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 0 }}>
            <BotSettingsButton colors={colors} tokens={tokens} label={t("card.botSettings")} onPress={onOpenBotSettings} />
            <NewChatButton
              colors={colors}
              tokens={tokens}
              label={t("card.newChat")}
              onPress={() => onOpenChat({ botId: bot.id, chatId: null, title: bot.name, hostId: host.key })}
            />
          </View>
        </View>

        {/* Below avatar: Row 1 = Model (+ Thinking), Row 2 = Permissions */}
        <View style={{ gap: 5 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 }}>
            <MetaChip colors={colors} tokens={tokens} icon="Sparkles" text={meta.providerModelText} primary />
            {meta.thinkingLabel ? <MetaChip colors={colors} tokens={tokens} text={t("card.thinking", { label: meta.thinkingLabel })} /> : null}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 }}>
            <MetaChip colors={colors} tokens={tokens} icon="Shield" text={meta.permissionText} />
            {!host.online ? (
              <MetaChip colors={colors} tokens={tokens} icon="WifiOff" text={t("card.hostOffline", { host: host.label })} tone="warning" />
            ) : null}
          </View>
        </View>
      </View>

      <View style={{ height: 1, backgroundColor: colors.border }} />

      <View style={{ padding: 6, gap: 2 }}>
        {!host.online ? (
          <EmptyChatHint colors={colors} text={t("card.hostOfflineChats")} />
        ) : chats.isLoading ? (
          <EmptyChatHint colors={colors} text={t("card.loadingChats")} />
        ) : chats.error ? (
          <EmptyChatHint colors={colors} text={t("card.loadError", { error: errorText(chats.error) })} />
        ) : visible.length === 0 ? (
          <EmptyChatHint
            colors={colors}
            text={hiddenClosedCount > 0 ? t("card.noChatsHiddenClosed", { count: hiddenClosedCount }) : t("card.noChats")}
          />
        ) : (
          <>
            {shownChats.map(({ chat, lamp, pinned }) => {
              const delegatedChildren = delegatedByParent.get(chat.id) ?? EMPTY_DELEGATED;
              return (
                <ChatItemRow
                  key={chat.id}
                  chat={chat}
                  lamp={lamp}
                  pinned={pinned}
                  highlight={chatHighlights[chat.id]}
                  showSubTasks={showSubTasks}
                  compact={compact}
                  colors={colors}
                  tokens={tokens}
                  t={t}
                  delegatedChildren={delegatedChildren}
                  onPress={() =>
                    onOpenChat({ botId: bot.id, chatId: chat.id, title: displayTitle(chat.title), hostId: host.key })
                  }
                  onOpenDelegatedChat={(child) =>
                    onOpenChat({
                      botId: child.botId,
                      chatId: child.chat.id,
                      title: displayTitle(child.chat.title),
                      hostId: child.hostId,
                    })
                  }
                  onDelegatedContextMenu={onDelegatedContextMenu}
                  onTogglePin={() => onTogglePinChat(bot.id, chat.id)}
                  onContextMenu={(anchor) => onChatContextMenu(bot, chat, anchor, pinned, delegatedChildren)}
                />
              );
            })}
            {hiddenCount > 0 || (expanded && visible.length > MAX_CHATS_PER_CARD) ? (
              <ExpandRow
                colors={colors}
                label={expanded ? t("card.showLess") : t("card.showMore", { count: hiddenCount })}
                expanded={expanded}
                onToggle={() => setExpanded((prev) => !prev)}
              />
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

function BotSettingsButton({ colors, tokens, label, onPress }: { colors: Colors; tokens: NativeTokens; label: string; onPress(): void }) {
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...tooltip(label)}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => [
        {
          width: 26,
          height: 26,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: hovered ? tokens.borderAccent : colors.border,
          backgroundColor: pressed ? colors.surface2 : hovered ? colors.surface2 : colors.surface0,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        },
        noSelect,
      ]}
    >
      <Icon name="SlidersHorizontal" size={12} color={hovered ? colors.foreground : colors.foregroundMuted} />
    </Pressable>
  );
}

function NewChatButton({ colors, tokens, label, onPress }: { colors: Colors; tokens: NativeTokens; label: string; onPress(): void }) {
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          height: 26,
          paddingHorizontal: 8,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: hovered ? tokens.borderAccent : colors.border,
          backgroundColor: pressed ? colors.surface2 : hovered ? colors.surface2 : colors.surface0,
          flexShrink: 0,
        },
        noSelect,
      ]}
    >
      <Icon name="Plus" size={12} color={hovered ? colors.foreground : colors.foregroundMuted} />
      <Text style={{ fontSize: ui(11), fontWeight: "500", color: hovered ? colors.foreground : colors.foregroundMuted }}>
        {label}
      </Text>
    </Pressable>
  );
}

function MetaChip({
  colors,
  tokens,
  icon,
  text,
  primary,
  tone,
}: {
  colors: Colors;
  tokens: NativeTokens;
  icon?: string;
  text: string;
  primary?: boolean;
  tone?: "warning";
}) {
  const bg =
    tone === "warning"
      ? withAlpha(tokens.statusDotWarning, tokens.dark ? 0.18 : 0.12)
      : primary
        ? colors.surface2
        : withAlpha(colors.surface2, tokens.dark ? 0.65 : 0.8);
  const fg = tone === "warning" ? tokens.statusDotWarning : primary ? colors.foreground : colors.foregroundMuted;
  return (
    <View
      style={{
        maxWidth: "100%",
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 2.5,
        borderRadius: 6,
        backgroundColor: bg,
      }}
    >
      {icon ? <Icon name={icon} size={11} color={fg} /> : null}
      <Text numberOfLines={1} ellipsizeMode="tail" style={{ flexShrink: 1, fontSize: ui(11), color: fg }}>
        {text}
      </Text>
    </View>
  );
}

function ChatItemRow({
  chat,
  lamp,
  pinned,
  highlight,
  showSubTasks,
  compact,
  colors,
  tokens,
  t,
  delegatedChildren,
  onPress,
  onOpenDelegatedChat,
  onDelegatedContextMenu,
  onTogglePin,
  onContextMenu,
}: {
  chat: BotChat;
  lamp: DashboardLampInfo;
  pinned: boolean;
  highlight?: TaskHighlightColor;
  showSubTasks: boolean;
  compact: boolean;
  colors: Colors;
  tokens: NativeTokens;
  t: DashboardTranslator;
  delegatedChildren: readonly DelegatedSubChat[];
  onPress(): void;
  onOpenDelegatedChat(child: DelegatedSubChat): void;
  onDelegatedContextMenu(child: DelegatedSubChat, anchor: LayoutRectangle): void;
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
  const hl = taskHighlightStyle(highlight, tokens.dark, rowHovered || pinHovered);
  const pinLabel = pinned ? t("card.unpinChat") : t("card.pinChat");
  const openLongPressMenu = () => {
    void measureAnchor(rowRef).then((anchor) => {
      if (anchor) onContextMenu(anchor);
    });
  };

  return (
    <View style={{ gap: 1 }}>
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
            {!showSubTasks && delegatedChildren.length > 0 ? (
              <View
                style={{
                  paddingHorizontal: 5,
                  paddingVertical: 1,
                  borderRadius: 4,
                  backgroundColor: colors.surface2,
                }}
              >
                <Text style={{ fontSize: ui(10), color: colors.foregroundMuted }}>
                  ↳ {delegatedChildren.length}
                </Text>
              </View>
            ) : null}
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
              backgroundColor: pressed ? colors.surface2 : pinHovered ? colors.surface2 : "transparent",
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

      {showSubTasks && delegatedChildren.length > 0 ? (
        <View style={{ paddingLeft: 24, paddingRight: 8, paddingBottom: 3, gap: 2 }}>
          {delegatedChildren.map((child) => (
            <DelegatedSyncLine
              key={child.chat.id}
              child={child}
              compact={compact}
              colors={colors}
              tokens={tokens}
              t={t}
              onPress={() => onOpenDelegatedChat(child)}
              onContextMenu={(anchor) => onDelegatedContextMenu(child, anchor)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function DelegatedSyncLine({
  child,
  compact,
  colors,
  tokens,
  t,
  onPress,
  onContextMenu,
}: {
  child: DelegatedSubChat;
  compact: boolean;
  colors: Colors;
  tokens: NativeTokens;
  t: DashboardTranslator;
  onPress(): void;
  onContextMenu(anchor: LayoutRectangle): void;
}) {
  const lineRef = useRef<View>(null);
  const { hovered, hoverProps } = useHover();
  const childTitle = displayTitle(child.chat.title);
  const statusText = delegatedStatusLabel(child, t);
  const dotColor =
    child.statusKind === "running"
      ? tokens.statusDotRunning
      : child.statusKind === "permission"
        ? tokens.statusDotWarning
        : child.statusKind === "error"
          ? tokens.statusDotDanger
          : child.statusKind === "idle"
            ? tokens.statusDotSuccess
            : tokens.foregroundExtraMuted;
  const openLongPressMenu = () => {
    void measureAnchor(lineRef).then((anchor) => {
      if (anchor) onContextMenu(anchor);
    });
  };

  return (
    <View ref={lineRef} collapsable={false}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${child.botName} · ${childTitle}, ${statusText}`}
        {...tooltip(t("menu.subtaskTooltip", { bot: child.botName }))}
        onPress={onPress}
        onLongPress={compact ? openLongPressMenu : undefined}
        {...contextMenuProps(onContextMenu)}
        {...hoverProps}
        style={({ pressed }) => [
          {
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 6,
            paddingVertical: 2.5,
            borderRadius: 5,
            backgroundColor: pressed
              ? colors.surface2
              : hovered
                ? tokens.interactionHighlight
                : withAlpha(colors.surface2, tokens.dark ? 0.36 : 0.55),
          },
          noSelect,
        ]}
      >
        <Text style={{ fontSize: ui(10), color: tokens.foregroundExtraMuted, flexShrink: 0 }}>↳</Text>
        <View
          style={{
            width: 5.5,
            height: 5.5,
            borderRadius: 3,
            backgroundColor: dotColor,
            flexShrink: 0,
          }}
        />
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: ui(11),
            color: hovered ? colors.foreground : colors.foregroundMuted,
          }}
        >
          {child.botName} · {childTitle}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            fontSize: ui(10),
            fontWeight: "500",
            color: dotColor,
            flexShrink: 0,
          }}
        >
          {statusText}
        </Text>
      </Pressable>
    </View>
  );
}

function ExpandRow({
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

function EmptyChatHint({ colors, text }: { colors: Colors; text: string }) {
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 10 }}>
      <Text style={{ fontSize: ui(12), color: colors.foregroundMuted }}>{text}</Text>
    </View>
  );
}

function StateCard({
  colors,
  icon,
  title,
  description,
  action,
}: {
  colors: Colors;
  icon: string;
  title: string;
  description: string;
  action?: { label: string; onPress(): void };
}) {
  const { hovered, hoverProps } = useHover();
  return (
    <View
      style={{
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 36,
        paddingHorizontal: 20,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name={icon} size={22} color={colors.foregroundMuted} />
      <Text style={{ fontSize: ui(14), fontWeight: "600", color: colors.foreground, textAlign: "center" }}>
        {title}
      </Text>
      <Text style={{ fontSize: ui(12), color: colors.foregroundMuted, textAlign: "center", maxWidth: 380, lineHeight: 18 }}>
        {description}
      </Text>
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          {...hoverProps}
          style={({ pressed }) => [
            {
              marginTop: 4,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 7,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: pressed ? colors.surface2 : hovered ? colors.surface2 : colors.surface0,
            },
            noSelect,
          ]}
        >
          <Text style={{ fontSize: ui(12), fontWeight: "500", color: colors.foreground }}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
