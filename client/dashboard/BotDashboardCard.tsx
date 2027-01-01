import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View, type LayoutRectangle } from "react-native";
import { defaultModel, type Bot } from "../../shared/bot";
import { displayTitle } from "../../shared/chat";
import {
  matchesDashboardFilter,
  sortDashboardChats,
  type ChatHighlightColor,
  type DashboardFilter,
} from "../../shared/dashboard";
import { Avatar } from "../Avatar";
import type { BotChat } from "../chat-directory";
import { useBotChats, useBotHost, useProviders, type LocalHost } from "../data";
import { errorText, useHover, withAlpha, type NativeTokens } from "../native";
import { ui } from "../typography";
import { tooltip } from "../ui/Tooltip";
import { DashboardChatRow, ExpandChatsRow } from "./DashboardChatRow";
import { EmptyChatHint, noSelect, type Colors, type DashboardTranslator } from "./DashboardPrimitives";

const MAX_CHATS_PER_CARD = 6;

export interface BotCardReport {
  loaded: boolean;
  running: number;
  attention: number;
  idle: number;
  closed: number;
  visible: number;
}

export interface BotDashboardCardProps {
  bot: Bot;
  localHost: LocalHost;
  colors: Colors;
  tokens: NativeTokens;
  t: DashboardTranslator;
  compact: boolean;
  cardWidth: number | undefined;
  filter: DashboardFilter;
  showClosed: boolean;
  pinnedChatIds: readonly string[];
  highlightByChat: ReadonlyMap<string, ChatHighlightColor>;
  onOpenChat(input: { botId: string; chatId: string | null; title: string }): void;
  onOpenBotSettings(): void;
  onTogglePinChat(botId: string, chatId: string): void;
  onChatContextMenu(bot: Bot, chat: BotChat, anchor: LayoutRectangle, pinned: boolean): void;
  onReport(botId: string, report: BotCardReport | null): void;
}

export function BotDashboardCard({
  bot,
  localHost,
  colors,
  tokens,
  t,
  compact,
  cardWidth,
  filter,
  showClosed,
  pinnedChatIds,
  highlightByChat,
  onOpenChat,
  onOpenBotSettings,
  onTogglePinChat,
  onChatContextMenu,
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
      if (item.lamp.attention) attention += 1;
      else if (item.lamp.kind === "running") running += 1;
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

  useEffect(() => () => onReport(bot.id, null), [bot.id, onReport]);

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

  if (filter !== "all" && loaded && visible.length === 0) return null;

  const shownChats = expanded ? visible : visible.slice(0, MAX_CHATS_PER_CARD);
  const hiddenCount = visible.length - shownChats.length;
  const hiddenClosedCount = filter === "all" && !showClosed ? stats.closed : 0;

  const openLatestOrNew = () => {
    const first = sorted[0]?.chat;
    if (first) onOpenChat({ botId: bot.id, chatId: first.id, title: displayTitle(first.title) });
    else onOpenChat({ botId: bot.id, chatId: null, title: bot.name });
  };

  const cardBorder = stats.attention > 0
    ? withAlpha(tokens.statusDotWarning, tokens.dark ? 0.45 : 0.4)
    : stats.running > 0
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
              onPress={() => onOpenChat({ botId: bot.id, chatId: null, title: bot.name })}
            />
          </View>
        </View>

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
            {shownChats.map(({ chat, lamp, pinned }) => (
              <DashboardChatRow
                key={chat.id}
                chat={chat}
                lamp={lamp}
                pinned={pinned}
                highlight={highlightByChat.get(chat.id)}
                compact={compact}
                colors={colors}
                tokens={tokens}
                t={t}
                onPress={() => onOpenChat({ botId: bot.id, chatId: chat.id, title: displayTitle(chat.title) })}
                onTogglePin={() => onTogglePinChat(bot.id, chat.id)}
                onContextMenu={(anchor) => onChatContextMenu(bot, chat, anchor, pinned)}
              />
            ))}
            {hiddenCount > 0 || (expanded && visible.length > MAX_CHATS_PER_CARD) ? (
              <ExpandChatsRow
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
          backgroundColor: pressed || hovered ? colors.surface2 : colors.surface0,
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
          backgroundColor: pressed || hovered ? colors.surface2 : colors.surface0,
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
